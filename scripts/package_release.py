#!/usr/bin/env python3
"""
Build static CGO_ENABLED=0 release binaries, Walkthrough PDF, Branded Inno Setup .exe installer
(DataGrab-Setup-<version>.exe), release ZIP bundle, and SHA256SUMS.txt in dist/.
Usage: python scripts/package_release.py --version 1.0.0
"""
import argparse
import ctypes
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "dist"
ISS_SCRIPT = ROOT / "installer" / "groxy-desk.iss"
ICON_PATH = ROOT / "assets" / "datagrab.ico"
ICON_SIZES = (16, 24, 32, 48, 64, 256)
RESOURCE_PREFIX = ROOT / "cmd" / "groxy-desk" / "resource"
GRAB_BIN_SRC = Path(r"C:\Development\grab.progress\dist\grab-windows-amd64.exe")
GRABMAN_BIN_SRC = Path(r"C:\Development\grabman.progress\dist\grabman-windows-amd64.exe")


FROZEN_GRABMAN_BIN = DIST_DIR / "grabman-v1.0.0.exe"


def generate_icon(destination: Path, version: str) -> dict:
    metadata = subprocess.check_output(
        ["go", "run", "./cmd/datagrab-icon", "-out", str(destination.resolve()), "-version", version],
        cwd=ROOT,
        env={**os.environ, "CGO_ENABLED": "0"},
        text=True,
    )
    return json.loads(metadata)


def read_ico_frames(ico: bytes) -> dict[int, bytes]:
    reserved, kind, count = struct.unpack_from("<HHH", ico)
    if (reserved, kind, count) != (0, 1, len(ICON_SIZES)):
        raise ValueError("Invalid DataGrab ICO directory")
    entries = struct.Struct("<BBBBHHII")
    end = 6 + count * entries.size
    frames = {}
    for size, entry in zip(ICON_SIZES, entries.iter_unpack(ico[6:end]), strict=True):
        dim = size % 256
        if entry[:6] != (dim, dim, 0, 0, 1, 32):
            raise ValueError(f"Invalid DataGrab ICO frame header for {size}px")
        length, offset = entry[6:]
        if offset < end or length == 0 or offset + length > len(ico):
            raise ValueError(f"Invalid DataGrab ICO frame bounds for {size}px")
        frames[size] = ico[offset:offset + length]
    return frames


def build_windows_icons(version: str) -> tuple[dict, dict[int, bytes]]:
    resource = RESOURCE_PREFIX.with_name(RESOURCE_PREFIX.name + "_windows_amd64.syso")
    launcher_resources = sorted(path.name for path in resource.parent.glob("*.syso") if path != resource)
    if launcher_resources:
        raise RuntimeError(f"Unexpected launcher resources that could supply a second Windows icon: {launcher_resources}")

    with tempfile.TemporaryDirectory(prefix="datagrab-icon-", dir=resource.parent) as staging:
        staging = Path(staging)
        staged_icon = staging / "datagrab.ico"
        metadata = generate_icon(staged_icon, version)
        ico = staged_icon.read_bytes()
        frames = read_ico_frames(ico)
        config = {"RT_GROUP_ICON": {f"#{metadata['resource_id']}": {"0000": staged_icon.name}}}
        (staging / "winres.json").write_text(json.dumps(config), encoding="utf-8")
        winres_path = os.environ.get("DATAGRAB_WINRES")
        winres = [winres_path] if winres_path else ["go", "run", "github.com/tc-hib/go-winres@v0.3.3"]
        subprocess.run(
            [*winres, "make", "--in", "winres.json", "--arch", "amd64", "--out", RESOURCE_PREFIX.name],
            cwd=staging,
            env={**os.environ, "CGO_ENABLED": "0"},
            check=True,
        )
        (staging / resource.name).replace(resource)

    ICON_PATH.write_bytes(ico)
    ICON_PATH.with_name("groxy-desk.ico").write_bytes(ico)
    return metadata, frames


def read_pe_icon_frames(exe: Path, group_id: int | str) -> dict[int, bytes]:
    """Read the PNG payloads referenced by a Windows executable's icon group."""
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    signatures = (
        ("LoadLibraryExW", wintypes.HMODULE, (wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD)),
        ("FindResourceW", wintypes.HRSRC, (wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p)),
        ("SizeofResource", wintypes.DWORD, (wintypes.HMODULE, wintypes.HRSRC)),
        ("LoadResource", wintypes.HGLOBAL, (wintypes.HMODULE, wintypes.HRSRC)),
        ("LockResource", ctypes.c_void_p, (wintypes.HGLOBAL,)),
        ("FreeLibrary", wintypes.BOOL, (wintypes.HMODULE,)),
    )
    for name, restype, argtypes in signatures:
        function = getattr(kernel32, name)
        function.restype = restype
        function.argtypes = argtypes

    load_library_as_datafile = 0x00000002
    module = kernel32.LoadLibraryExW(str(exe.resolve(strict=True)), None, load_library_as_datafile)
    if not module:
        raise ctypes.WinError(ctypes.get_last_error())

    def resource(resource_type: int, resource_id: int | str) -> bytes:
        name = ctypes.c_wchar_p(resource_id) if isinstance(resource_id, str) else ctypes.c_void_p(resource_id)
        info = kernel32.FindResourceW(module, ctypes.cast(name, ctypes.c_void_p), resource_type)
        if not info:
            raise ctypes.WinError(ctypes.get_last_error())
        data = kernel32.LoadResource(module, info)
        address = kernel32.LockResource(data) if data else None
        size = kernel32.SizeofResource(module, info)
        if not address or not size:
            raise ValueError(f"{exe}: empty resource {resource_type}/{resource_id}")
        return ctypes.string_at(address, size)

    try:
        group = resource(14, group_id)  # RT_GROUP_ICON
        reserved, kind, count = struct.unpack_from("<HHH", group)
        entries = struct.Struct("<BBBBHHIH")
        if (reserved, kind) != (0, 1) or len(group) != 6 + count * entries.size:
            raise ValueError(f"{exe}: invalid icon group {group_id}")
        frames = {}
        for width, height, colors, reserved, planes, bits, size, icon_id in entries.iter_unpack(group[6:]):
            dimension = width or 256
            if width != height or (colors, reserved, planes, bits) != (0, 0, 1, 32) or dimension in frames:
                raise ValueError(f"{exe}: invalid icon entry {icon_id} in group {group_id}")
            png = resource(3, icon_id)  # RT_ICON
            if len(png) != size:
                raise ValueError(f"{exe}: incorrect size for icon resource {icon_id}")
            frames[dimension] = png
        return frames
    finally:
        kernel32.FreeLibrary(module)


def find_iscc() -> Path:
    local_appdata = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        Path(local_appdata) / "Programs" / "Inno Setup 6" / "ISCC.exe" if local_appdata else None,
        Path(r"C:\Program Files (x86)\Inno Setup 6\ISCC.exe"),
        Path(r"C:\Program Files\Inno Setup 6\ISCC.exe"),
        Path(shutil.which("ISCC") or "") if shutil.which("ISCC") else None,
        Path(shutil.which("ISCC.exe") or "") if shutil.which("ISCC.exe") else None,
    ]
    for cand in candidates:
        if cand and cand.is_file():
            return cand
    raise FileNotFoundError(
        "Inno Setup 6 compiler (ISCC.exe) not found. Install via: "
        "winget install --id JRSoftware.InnoSetup -e --accept-package-agreements --accept-source-agreements"
    )


def build_binary(goos: str, goarch: str, pkg: str, out_path: Path, version: str, *, windows_gui: bool = False):
    env = dict(os.environ)
    env["CGO_ENABLED"] = "0"
    env["GOOS"] = goos
    env["GOARCH"] = goarch
    ldflags = f"-s -w -X groxy-desk.Version={version}"
    if windows_gui:
        ldflags += " -H=windowsgui"
    cmd = [
        "go",
        "build",
        "-trimpath",
        f"-ldflags={ldflags}",
        "-o",
        str(out_path),
        pkg,
    ]
    print(f"Building {out_path.name} ({goos}/{goarch})...")
    subprocess.run(cmd, cwd=ROOT, env=env, check=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def prune_verify_scratch_dirs(dist_root: Path) -> list[str]:
    """Remove temporary dist/verify-* scratch entries once packaging/verification succeeds,
    leaving numbered release directories (e.g. v1.6.7, v1.6.8, v1.6.9-devtools) intact."""
    if not dist_root.is_dir():
        return []
    removed = []
    for entry in sorted(dist_root.iterdir()):
        if not entry.name.startswith("verify-"):
            continue
        if entry.is_dir():
            shutil.rmtree(entry, ignore_errors=True)
        else:
            entry.unlink(missing_ok=True)
        removed.append(entry.name)
    return removed


def verify_frozen_cli(path: Path, version: str):
    output = subprocess.check_output([str(path), "--version"], text=True, timeout=15)
    if not re.search(rf"(?<![\w.])v?{re.escape(version)}(?![\w.+-])", output):
        raise RuntimeError(f"Expected {path} to report frozen version {version}")


def main():
    parser = argparse.ArgumentParser(description="Package DataGrab release artifacts into dist/")
    build_version = re.search(r'^var Version = "(\d+\.\d+\.\d+)"$',
                              (ROOT / "version.go").read_text(encoding="utf-8"), re.MULTILINE)
    if not build_version:
        parser.error("could not read the DataGrab build version from version.go")
    parser.add_argument("--version", default=build_version[1], help="SemVer version string without leading v")
    parser.add_argument("--local-candidate", action="store_true",
                        help="build the current worktree with the requested version for local testing")
    parser.add_argument("--output-dir", type=Path, default=DIST_DIR)
    parser.add_argument("--grab-bin", type=Path, default=GRAB_BIN_SRC)
    parser.add_argument("--grabman-bin", type=Path)
    parser.add_argument("--reuse-guide", action="store_true", help="package the existing verified release PDF")
    args = parser.parse_args()
    version = args.version.lstrip("v")
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        parser.error("--version must be MAJOR.MINOR.PATCH")
    if version != build_version[1] and not args.local_candidate:
        parser.error(f"--version must match the DataGrab build version ({build_version[1]}) unless building a local candidate")
    dist_dir = args.output_dir.resolve()
    grab_bin = args.grab_bin.resolve(strict=True)
    grabman_bin = (args.grabman_bin or (
        FROZEN_GRABMAN_BIN if FROZEN_GRABMAN_BIN.is_file() else GRABMAN_BIN_SRC
    )).resolve(strict=True)
    verify_frozen_cli(grab_bin, "1.1.0")
    verify_frozen_cli(grabman_bin, "1.0.0")
    iscc = find_iscc()
    dist_dir.mkdir(parents=True, exist_ok=True)

    desk_win = dist_dir / "datagrab-windows-amd64.exe"
    deskd_win = dist_dir / "datagrabd-windows-amd64.exe"
    deskd_linux = dist_dir / "datagrabd-linux-amd64"

    icon, icon_frames = build_windows_icons(version)
    build_binary("windows", "amd64", "./cmd/groxy-desk", desk_win, version, windows_gui=True)
    if read_pe_icon_frames(desk_win, icon["resource_id"]) != icon_frames:
        raise RuntimeError(f"{desk_win}: embedded icon does not match the default-theme badge")
    build_binary("windows", "amd64", "./cmd/groxy-deskd", deskd_win, version)
    build_binary("linux", "amd64", "./cmd/groxy-deskd", deskd_linux, version)

    guide_prefix = "DataGrab" if tuple(map(int, version.split("."))) >= (1, 6, 0) else "Groxy-Desk"
    pdf_src = ROOT / "docs" / "releases" / "pdf" / f"{guide_prefix}-v{version}-Guide.pdf"
    if not args.reuse_guide:
        subprocess.run(
            [sys.executable, str(ROOT / "docs" / "releases" / "generate_release_guides.py"), version],
            cwd=ROOT,
            check=True,
        )
    pdf_dist = dist_dir / f"DataGrab-v{version}-Guide.pdf"
    shutil.copy2(pdf_src, pdf_dist)

    setup_exe = dist_dir / f"DataGrab-Setup-{version}.exe"
    print(f"Compiling {setup_exe.name} via Inno Setup 6 ({iscc})...")
    subprocess.run(
        [
            str(iscc),
            f"/DMyAppVersion={version}",
            f"/DGrabBinSource={grab_bin}",
            f"/DGrabmanBinSource={grabman_bin}",
            f"/DDeskBuildDir={dist_dir}",
            f"/DGuideSource={pdf_dist}",
            f"/DDefaultInstallTheme={icon['default_install_theme']}",
            f"/DMyAppUserModelId={icon['app_user_model_id']}",
            f"/DShortcutIconDigest={icon['shortcut_icon_digest']}",
            str(ISS_SCRIPT),
        ],
        cwd=ISS_SCRIPT.parent,
        check=True,
    )
    if not setup_exe.is_file() or setup_exe.stat().st_size == 0:
        raise RuntimeError(f"Expected Inno Setup output {setup_exe} was not created.")
    if read_pe_icon_frames(setup_exe, "MAINICON") != icon_frames:
        raise RuntimeError(f"{setup_exe}: setup icon does not match the default-theme badge")

    bundle_zip = dist_dir / f"datagrab-v{version}-bundle.zip"
    include_rel = [
        "README.md",
        "CHANGELOG.md",
        "AGENTS.md",
        "GROXY-DESK-EXPERT.md",
        "HANDOFF.md",
        "docs/TESTING.md",
        "specifications/GROXY-DESK-SPEC-100.md",
        "specifications/GROXY-DESK-SPEC-101.md",
        f"specifications/GROXY-DESK-SPEC-{version.replace('.', '')}.md",
        f"docs/releases/pdf/DataGrab-v{version}-RELEASE-NOTES.md",
        "src/desk.grab",
        "views/workbench.grab.html",
        "installer/groxy-desk.iss",
        "assets/datagrab.ico",
        "assets/groxy-desk.ico",
        "assets/grex-about-emblem-synced-g-honey.svg",
        "assets/settings-svgrepo-com.svg",
        "assets/sort-asc-desc.svg",
    ]

    with zipfile.ZipFile(bundle_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(desk_win, desk_win.name)
        zf.write(deskd_win, deskd_win.name)
        zf.write(deskd_linux, deskd_linux.name)
        zf.write(grab_bin, "bin/grab.exe")
        zf.write(grabman_bin, "bin/grabman.exe")
        zf.write(pdf_dist, pdf_dist.name)
        zf.write(pdf_dist, f"docs/releases/pdf/{pdf_dist.name}")
        for rel in dict.fromkeys(include_rel):
            p = ROOT / rel
            if p.exists():
                zf.write(p, rel)
        local_drafts = {"public/desk/new.html", "public/desk/new.css"}
        for folder in ("public/desk", "public/grex", "docs/badges"):
            for f in sorted((ROOT / folder).rglob("*")):
                rel = f.relative_to(ROOT).as_posix()
                if f.is_file() and rel not in local_drafts:
                    zf.write(f, rel)

    artifact_paths = sorted(
        [setup_exe, desk_win, deskd_win, deskd_linux, pdf_dist, bundle_zip],
        key=lambda p: p.name,
    )
    sums_lines = [f"{sha256_file(p)}  {p.name}" for p in artifact_paths]
    sums_file = dist_dir / "SHA256SUMS.txt"
    sums_file.write_text("\n".join(sums_lines) + "\n", encoding="utf-8")

    print(f"\nPackaged release artifacts in {dist_dir}:")
    for p in artifact_paths + [sums_file]:
        print(f"  - {p.name} ({p.stat().st_size} bytes)")

    prune_target = DIST_DIR if (dist_dir == DIST_DIR or dist_dir.parent == DIST_DIR) else dist_dir
    pruned = prune_verify_scratch_dirs(prune_target)
    if pruned:
        print(f"\nPruned {len(pruned)} temporary verify-* scratch item(s) from {prune_target}: {', '.join(pruned)}")


if __name__ == "__main__":
    main()
