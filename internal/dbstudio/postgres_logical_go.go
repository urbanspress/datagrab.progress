package dbstudio

import (
	"context"
	"database/sql"
	"encoding/base64"
	"strings"
)

const postgresGoHeader = "-- DataGrab PostgreSQL logical SQL v1\n"

const postgresGoSettings = `SET LOCAL search_path = pg_catalog;
SET LOCAL standard_conforming_strings = on;
SET LOCAL row_security = off;
SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL IntervalStyle = postgres;
SET LOCAL TimeZone = 'UTC';
SET LOCAL bytea_output = hex;
SET LOCAL extra_float_digits = 3;
SET LOCAL default_table_access_method = heap;
SET LOCAL default_tablespace = '';
`

const postgresUserNamespace = `n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_'`

type postgresGoRelation struct {
	oid                int64
	schema, name, kind string
}

func (r postgresGoRelation) sqlName() string {
	return quoteIdent("postgres", r.schema) + "." + quoteIdent("postgres", r.name)
}

type postgresGoSequence struct {
	postgresGoRelation
	options, dataType, ownerColumn string
	ownerTable                     int64
	identity                       bool
}

// Inventory uses an allowlist. A schema outside this format's coverage must
// use the native snapshot path so its objects cannot be lost during a replay.
func checkPostgresGoInventory(ctx context.Context, c *sql.Conn) error {
	const query = `WITH ns AS (SELECT oid,nspname FROM pg_namespace n WHERE ` + postgresUserNamespace + `),
		r AS (SELECT c.* FROM pg_class c JOIN ns ON ns.oid=c.relnamespace)
		SELECT CASE
		  WHEN EXISTS (SELECT FROM pg_namespace n JOIN ns USING(oid)
			WHERE n.nspname <> 'public' AND (n.nspacl IS NOT NULL OR n.nspowner <> (SELECT oid FROM pg_roles WHERE rolname=current_user)))
		    THEN 'schema ownership or grants'
		  WHEN EXISTS (SELECT FROM r WHERE relkind NOT IN ('r','i','S') OR relispartition OR relpersistence <> 'p'
		    OR relacl IS NOT NULL OR reloptions IS NOT NULL OR reltablespace <> 0
		    OR relrowsecurity OR relforcerowsecurity
		    OR (relkind='r' AND (relreplident <> 'd' OR relam <> (SELECT oid FROM pg_am WHERE amname='heap')
		      OR relowner <> (SELECT oid FROM pg_roles WHERE rolname=current_user)))
		    OR (relkind='S' AND relowner <> (SELECT oid FROM pg_roles WHERE rolname=current_user)))
		    THEN 'relation type, ownership, grants or storage options'
		  WHEN EXISTS (SELECT FROM pg_inherits WHERE inhrelid IN (SELECT oid FROM r) OR inhparent IN (SELECT oid FROM r))
		    THEN 'table inheritance'
		  WHEN EXISTS (SELECT FROM pg_index i JOIN r ON r.oid=i.indexrelid
		    WHERE NOT (i.indisvalid AND i.indisready AND i.indislive) OR i.indisclustered OR i.indisreplident)
		    THEN 'index state'
		  WHEN EXISTS (SELECT FROM pg_attribute a JOIN r ON r.oid=a.attrelid WHERE r.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
		    AND (a.attacl IS NOT NULL OR a.attoptions IS NOT NULL OR a.attfdwoptions IS NOT NULL OR a.attstattarget <> -1
		      OR a.attcompression <> '' OR a.attstorage <> (SELECT typstorage FROM pg_type WHERE oid=a.atttypid)
	      OR a.atttypid NOT IN (SELECT oid FROM pg_type WHERE typnamespace='pg_catalog'::regnamespace
	        AND typname !~ '^_?(reg(class|collation|config|dictionary|namespace|oper|operator|proc|procedure|role|type)|pg_node_tree|tid|xid8?|cid)$')))
		    THEN 'column type, grants or storage options'
		  WHEN EXISTS (SELECT FROM pg_constraint c JOIN r ON r.oid=c.conrelid
		    WHERE c.contype NOT IN ('n','c','p','u','f','x') OR (c.contype='n' AND (NOT c.convalidated OR c.connoinherit))
		      OR (c.contype='f' AND c.confrelid NOT IN (SELECT oid FROM r WHERE relkind='r')))
		    THEN 'constraint type or validation state'
		  WHEN EXISTS (SELECT FROM pg_trigger t JOIN r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal OR t.tgenabled <> 'O')
		    OR EXISTS (SELECT FROM pg_rewrite w JOIN r ON r.oid=w.ev_class)
		    OR EXISTS (SELECT FROM pg_policy p JOIN r ON r.oid=p.polrelid)
		    THEN 'triggers, rules or row policies'
		  WHEN EXISTS (SELECT FROM pg_proc WHERE pronamespace IN (SELECT oid FROM ns))
		    OR EXISTS (SELECT FROM pg_type WHERE typnamespace IN (SELECT oid FROM ns) AND NOT (
		      (typtype='c' AND typrelid IN (SELECT oid FROM r WHERE relkind='r'))
		      OR (typtype='b' AND typelem IN (SELECT oid FROM pg_type WHERE typtype='c' AND typrelid IN (SELECT oid FROM r WHERE relkind='r')))))
		    THEN 'user-defined functions or types'
		  WHEN EXISTS (SELECT FROM pg_default_acl)
		    OR EXISTS (SELECT FROM pg_largeobject_metadata)
		    OR EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
		    OR EXISTS (SELECT FROM pg_foreign_data_wrapper)
		    OR EXISTS (SELECT FROM pg_publication)
		    OR EXISTS (SELECT FROM pg_event_trigger)
		    OR EXISTS (SELECT FROM pg_cast WHERE oid >= 16384)
		    OR EXISTS (SELECT FROM pg_transform WHERE oid >= 16384)
		    OR EXISTS (SELECT FROM pg_language WHERE oid >= 16384 AND lanname <> 'plpgsql')
		    THEN 'database-wide objects or default grants'
		  WHEN EXISTS (SELECT FROM pg_depend
		    WHERE refclassid='pg_namespace'::regclass AND refobjid IN (SELECT oid FROM ns)
		      AND classid NOT IN ('pg_class'::regclass,'pg_type'::regclass,'pg_constraint'::regclass))
		    OR EXISTS (SELECT FROM pg_seclabel WHERE objoid IN (SELECT oid FROM ns UNION SELECT oid FROM r))
		    THEN 'unsupported schema objects or security labels'
		  ELSE '' END`
	var issue string
	if err := c.QueryRowContext(ctx, query).Scan(&issue); err != nil {
		return err
	}
	if issue != "" {
		return writeFenceUnavailable("The built-in PostgreSQL snapshot cannot preserve "+issue+". A compatible pg_dump is required for this database.", nil)
	}
	return nil
}

func capturePostgresGo(ctx context.Context, c *sql.Conn, clean bool) ([]byte, error) {
	if _, err := c.ExecContext(ctx, postgresGoSettings); err != nil {
		return nil, err
	}
	if err := checkPostgresGoInventory(ctx, c); err != nil {
		return nil, err
	}
	var image limitedDump
	appendSQL := func(s string) error {
		_, err := image.Write([]byte(s))
		return err
	}
	var schemas []string
	err := scanPostgresGo(ctx, c, `SELECT n.nspname, pg_get_userbyid(n.nspowner), coalesce(n.nspacl::text,''), coalesce(obj_description(n.oid,'pg_namespace'),'')
		FROM pg_namespace n WHERE `+postgresUserNamespace+` ORDER BY n.nspname COLLATE "C"`,
		func(row *sql.Rows) error {
			var name, owner, acl, comment string
			if err := row.Scan(&name, &owner, &acl, &comment); err != nil {
				return err
			}
			if name != "public" {
				schemas = append(schemas, name)
				return nil
			}
			// public persists through replay. Include its metadata in the baseline.
			if !clean {
				return appendSQL("-- public " + base64.StdEncoding.EncodeToString([]byte(owner+"\x00"+acl+"\x00"+comment)) + "\n")
			}
			return nil
		})
	if err != nil {
		return nil, err
	}
	publicMetadata := string(image.buf.Bytes())
	image.buf.Reset()
	var tables []postgresGoRelation
	err = scanPostgresGo(ctx, c, `SELECT c.oid::bigint, n.nspname, c.relname, c.relkind::text
		FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
		WHERE c.relkind='r' AND `+postgresUserNamespace+` ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C"`,
		func(row *sql.Rows) error {
			var t postgresGoRelation
			if err := row.Scan(&t.oid, &t.schema, &t.name, &t.kind); err != nil {
				return err
			}
			tables = append(tables, t)
			return nil
		})
	if err != nil {
		return nil, err
	}
	sequences, err := postgresGoSequences(ctx, c)
	if err != nil {
		return nil, err
	}
	if clean {
		for _, t := range tables {
			if err := postgresGoForeignKeys(ctx, c, t, true, appendSQL); err != nil {
				return nil, err
			}
			// A default can reference a sequence owned by another table.
			if err := scanPostgresGo(ctx, c, `SELECT a.attname FROM pg_attrdef d JOIN pg_attribute a
			  ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=$1::bigint::oid
			  AND a.attgenerated='' AND a.attidentity='' ORDER BY a.attnum`, func(row *sql.Rows) error {
				var column string
				if err := row.Scan(&column); err != nil {
					return err
				}
				return appendSQL("ALTER TABLE " + t.sqlName() + " ALTER COLUMN " + quoteIdent("postgres", column) + " DROP DEFAULT;\n")
			}, t.oid); err != nil {
				return nil, err
			}
		}
		for _, t := range tables {
			if err := appendSQL("DROP TABLE " + t.sqlName() + ";\n"); err != nil {
				return nil, err
			}
		}
		for _, s := range sequences {
			if s.ownerTable == 0 {
				if err := appendSQL("DROP SEQUENCE " + s.sqlName() + ";\n"); err != nil {
					return nil, err
				}
			}
		}
		for _, schema := range schemas {
			if err := appendSQL("DROP SCHEMA " + quoteIdent("postgres", schema) + ";\n"); err != nil {
				return nil, err
			}
		}
		return image.buf.Bytes(), nil
	}
	if err := appendSQL(postgresGoHeader + postgresGoSettings + publicMetadata); err != nil {
		return nil, err
	}
	for _, schema := range schemas {
		if err := appendSQL("CREATE SCHEMA " + quoteIdent("postgres", schema) + ";\n"); err != nil {
			return nil, err
		}
	}
	for _, s := range sequences {
		if !s.identity {
			if err := appendSQL("CREATE SEQUENCE " + s.sqlName() + " AS " + s.dataType + s.options + ";\n"); err != nil {
				return nil, err
			}
		}
	}
	tableNames := make(map[int64]string, len(tables))
	var defaults []string
	dataColumns := make(map[int64][]string, len(tables))
	for _, t := range tables {
		var ddl string
		var tableDefaults []string
		ddl, tableDefaults, dataColumns[t.oid], err = postgresGoTable(ctx, c, t, sequences)
		if err != nil {
			return nil, err
		}
		if err := appendSQL(ddl); err != nil {
			return nil, err
		}
		tableNames[t.oid] = t.sqlName()
		defaults = append(defaults, tableDefaults...)
	}
	for _, ddl := range defaults {
		if err := appendSQL(ddl); err != nil {
			return nil, err
		}
	}
	for _, s := range sequences {
		if !s.identity && s.ownerTable != 0 {
			table := tableNames[s.ownerTable]
			if table == "" {
				return nil, writeFenceUnavailable("The built-in snapshot cannot resolve a PostgreSQL sequence owner.", nil)
			}
			if err := appendSQL("ALTER SEQUENCE " + s.sqlName() + " OWNED BY " + table + "." + quoteIdent("postgres", s.ownerColumn) + ";\n"); err != nil {
				return nil, err
			}
		}
	}
	for _, t := range tables {
		if err := postgresGoRows(ctx, c, t, dataColumns[t.oid], appendSQL); err != nil {
			return nil, err
		}
	}
	for _, s := range sequences {
		var stmt string
		err := c.QueryRowContext(ctx, `SELECT format('SELECT pg_catalog.setval(%L, %s, %L);', $1::text, last_value, is_called)
			FROM `+s.sqlName(), s.sqlName()).Scan(&stmt)
		if err != nil {
			return nil, err
		}
		if err := appendSQL(stmt + "\n"); err != nil {
			return nil, err
		}
	}
	for _, t := range tables {
		if err := postgresGoConstraints(ctx, c, t, appendSQL); err != nil {
			return nil, err
		}
	}
	if err := postgresGoIndexes(ctx, c, appendSQL); err != nil {
		return nil, err
	}
	for _, t := range tables {
		if err := postgresGoForeignKeys(ctx, c, t, false, appendSQL); err != nil {
			return nil, err
		}
	}
	if err := postgresGoComments(ctx, c, appendSQL); err != nil {
		return nil, err
	}
	return image.buf.Bytes(), nil
}

func scanPostgresGo(ctx context.Context, c *sql.Conn, query string, read func(*sql.Rows) error, args ...any) error {
	rows, err := c.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := read(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func postgresGoSequences(ctx context.Context, c *sql.Conn) ([]postgresGoSequence, error) {
	var sequences []postgresGoSequence
	err := scanPostgresGo(ctx, c, `SELECT c.oid::bigint,n.nspname,c.relname,s.seqtypid::regtype::text,
		format(' INCREMENT BY %s MINVALUE %s MAXVALUE %s START WITH %s CACHE %s %s',
		  s.seqincrement,s.seqmin,s.seqmax,s.seqstart,s.seqcache,CASE WHEN s.seqcycle THEN 'CYCLE' ELSE 'NO CYCLE' END),
		coalesce(d.refobjid::bigint,0),coalesce(a.attname,''),coalesce(d.deptype='i',false)
		FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
		LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=c.oid AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i')
		LEFT JOIN pg_attribute a ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid
		WHERE `+postgresUserNamespace+` ORDER BY n.nspname COLLATE "C",c.relname COLLATE "C"`,
		func(row *sql.Rows) error {
			var s postgresGoSequence
			if err := row.Scan(&s.oid, &s.schema, &s.name, &s.dataType, &s.options, &s.ownerTable, &s.ownerColumn, &s.identity); err != nil {
				return err
			}
			sequences = append(sequences, s)
			return nil
		})
	return sequences, err
}

func postgresGoTable(ctx context.Context, c *sql.Conn, t postgresGoRelation, sequences []postgresGoSequence) (string, []string, []string, error) {
	var fields, defaults, values []string
	err := scanPostgresGo(ctx, c, `SELECT a.attname, format_type(a.atttypid,a.atttypmod),
		a.attnotnull,coalesce(nn.conname,''),a.attidentity::text,a.attgenerated::text,
		coalesce(pg_get_expr(d.adbin,d.adrelid),''), CASE WHEN a.attcollation <> ty.typcollation THEN a.attcollation::regcollation::text ELSE '' END
		FROM pg_attribute a JOIN pg_type ty ON ty.oid=a.atttypid
		LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
		LEFT JOIN pg_constraint nn ON nn.conrelid=a.attrelid AND nn.contype='n' AND nn.conkey=ARRAY[a.attnum]
		WHERE a.attrelid=$1::bigint::oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`,
		func(row *sql.Rows) error {
			var name, dataType, notNullName, identity, generated, expr, collation string
			var notNull bool
			if err := row.Scan(&name, &dataType, &notNull, &notNullName, &identity, &generated, &expr, &collation); err != nil {
				return err
			}
			column := quoteIdent("postgres", name)
			field := column + " " + dataType
			if collation != "" {
				field += " COLLATE " + collation
			}
			if notNull {
				if notNullName != "" {
					field += " CONSTRAINT " + quoteIdent("postgres", notNullName)
				}
				field += " NOT NULL"
			}
			switch {
			case identity != "":
				mode := "BY DEFAULT"
				if identity == "a" {
					mode = "ALWAYS"
				}
				var options string
				for _, s := range sequences {
					if s.identity && s.ownerTable == t.oid && s.ownerColumn == name {
						options = "SEQUENCE NAME " + s.sqlName() + s.options
						break
					}
				}
				if options == "" {
					return writeFenceUnavailable("The built-in snapshot cannot resolve a PostgreSQL identity sequence.", nil)
				}
				field += " GENERATED " + mode + " AS IDENTITY (" + options + ")"
			case generated != "":
				mode := "STORED"
				if generated == "v" {
					mode = "VIRTUAL"
				}
				field += " GENERATED ALWAYS AS (" + expr + ") " + mode
			case expr != "":
				defaults = append(defaults, "ALTER TABLE "+t.sqlName()+" ALTER COLUMN "+column+" SET DEFAULT "+expr+";\n")
			}
			if generated == "" {
				values = append(values, column)
			}
			fields = append(fields, field)
			return nil
		}, t.oid)
	return "CREATE TABLE " + t.sqlName() + " (" + strings.Join(fields, ", ") + ");\n", defaults, values, err
}

func postgresGoRows(ctx context.Context, c *sql.Conn, t postgresGoRelation, columns []string, appendSQL func(string) error) error {
	insert := "INSERT INTO " + t.sqlName()
	expr := "''"
	suffix := " DEFAULT VALUES;\n"
	if len(columns) > 0 {
		expressions := make([]string, len(columns))
		for i, col := range columns {
			expressions[i] = "pg_catalog.quote_nullable(" + col + "::text)"
		}
		insert += " (" + strings.Join(columns, ", ") + ") OVERRIDING SYSTEM VALUE VALUES ("
		expr = strings.Join(expressions, " || ', ' || ")
		suffix = ");\n"
	}
	return scanPostgresGo(ctx, c, "SELECT ("+expr+") COLLATE \"C\" AS data FROM "+t.sqlName()+" ORDER BY data",
		func(row *sql.Rows) error {
			var values string
			if err := row.Scan(&values); err != nil {
				return err
			}
			return appendSQL(insert + values + suffix)
		})
}

func postgresGoConstraints(ctx context.Context, c *sql.Conn, t postgresGoRelation, appendSQL func(string) error) error {
	return scanPostgresGo(ctx, c, `SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
		WHERE conrelid=$1::bigint::oid AND contype NOT IN ('n','f') ORDER BY conname COLLATE "C"`,
		func(row *sql.Rows) error {
			var name, ddl string
			if err := row.Scan(&name, &ddl); err != nil {
				return err
			}
			return appendSQL("ALTER TABLE " + t.sqlName() + " ADD CONSTRAINT " + quoteIdent("postgres", name) + " " + ddl + ";\n")
		}, t.oid)
}

func postgresGoForeignKeys(ctx context.Context, c *sql.Conn, t postgresGoRelation, clean bool, appendSQL func(string) error) error {
	return scanPostgresGo(ctx, c, `SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint
		WHERE conrelid=$1::bigint::oid AND contype='f' ORDER BY conname COLLATE "C"`,
		func(row *sql.Rows) error {
			var name, ddl string
			if err := row.Scan(&name, &ddl); err != nil {
				return err
			}
			prefix := "ALTER TABLE " + t.sqlName()
			if clean {
				return appendSQL(prefix + " DROP CONSTRAINT " + quoteIdent("postgres", name) + ";\n")
			}
			return appendSQL(prefix + " ADD CONSTRAINT " + quoteIdent("postgres", name) + " " + ddl + ";\n")
		}, t.oid)
}

func postgresGoIndexes(ctx context.Context, c *sql.Conn, appendSQL func(string) error) error {
	return scanPostgresGo(ctx, c, `SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i
		JOIN pg_class r ON r.oid=i.indexrelid JOIN pg_namespace n ON n.oid=r.relnamespace
		WHERE `+postgresUserNamespace+` AND NOT EXISTS (
		 SELECT FROM pg_constraint k WHERE k.conindid=i.indexrelid AND k.contype IN ('p','u','x'))
		ORDER BY n.nspname COLLATE "C",r.relname COLLATE "C"`, func(row *sql.Rows) error {
		var ddl string
		if err := row.Scan(&ddl); err != nil {
			return err
		}
		return appendSQL(ddl + ";\n")
	})
}

func postgresGoComments(ctx context.Context, c *sql.Conn, appendSQL func(string) error) error {
	return scanPostgresGo(ctx, c, `WITH notes AS (
		SELECT format('COMMENT ON SCHEMA %I IS %L;',n.nspname,d.description) stmt
		 FROM pg_description d JOIN pg_namespace n ON d.objoid=n.oid
		 WHERE d.classoid='pg_namespace'::regclass AND n.nspname <> 'public' AND `+postgresUserNamespace+`
		UNION ALL
		SELECT CASE WHEN a.attname IS NOT NULL THEN format('COMMENT ON COLUMN %I.%I.%I IS %L;',n.nspname,r.relname,a.attname,d.description)
		 ELSE format('COMMENT ON %s %I.%I IS %L;',CASE r.relkind WHEN 'r' THEN 'TABLE' WHEN 'i' THEN 'INDEX' ELSE 'SEQUENCE' END,n.nspname,r.relname,d.description) END
		 FROM pg_description d JOIN pg_class r ON d.objoid=r.oid JOIN pg_namespace n ON n.oid=r.relnamespace
		 LEFT JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum=d.objsubid
		 WHERE d.classoid='pg_class'::regclass AND `+postgresUserNamespace+`
		UNION ALL
		SELECT format('COMMENT ON CONSTRAINT %I ON %I.%I IS %L;',k.conname,n.nspname,r.relname,d.description)
		 FROM pg_description d JOIN pg_constraint k ON d.objoid=k.oid
		 JOIN pg_class r ON k.conrelid=r.oid JOIN pg_namespace n ON n.oid=r.relnamespace
		 WHERE d.classoid='pg_constraint'::regclass AND `+postgresUserNamespace+`
	) SELECT stmt FROM notes ORDER BY stmt COLLATE "C"`, func(row *sql.Rows) error {
		var stmt string
		if err := row.Scan(&stmt); err != nil {
			return err
		}
		return appendSQL(stmt + "\n")
	})
}
