"""Checks that the installer works on this system, without Docker.

Runs `install` with Docker and the questions replaced, then looks at what it wrote.
CI runs it on Windows and macOS:  python tests/check_installer.py
"""
import builtins
import getpass
import importlib.util
import io
import os
import subprocess
import sys
import tempfile
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = "questbee"
if (ROOT / ".env").exists() and not os.environ.get("CI"):
    print("Checking a copy, because this folder has a working install.")

# Work on a copy, so a real install is never touched
work = Path(tempfile.mkdtemp()) / "a folder (1) ñ"
shutil.copytree(ROOT, work, ignore=shutil.ignore_patterns(
    ".git", "node_modules", ".next", ".env", "kong.yml", "backups", ".tools", "*_cache", "__pycache__"))

calls = []


class Done:
    returncode, stdout, stderr = 0, b"", b""


def fake_run(cmd, **kw):
    if isinstance(cmd, list):
        assert not kw.get("shell"), f"a list with shell=True only runs its first word: {cmd}"
    else:
        assert "bash -c '" not in cmd, f"Windows does not understand single quotes: {cmd}"
    calls.append(cmd)
    return Done()


def answer(prompt=""):
    text = prompt.lower()
    if "email" in text and "[y" not in text:
        return "ana@example.com"
    if "enter number" in text:
        return "1"
    return ""


class Reply(io.BytesIO):
    status = 200
    headers = {}


sys.path.insert(0, str(work))
spec = importlib.util.spec_from_file_location(APP, work / f"{APP}.py")
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)
subprocess.run = fake_run
builtins.input = answer
getpass.getpass = lambda *a, **k: "contraseña-larga"
app.time.sleep = lambda s: None
import urllib.request  # noqa: E402
urllib.request.urlopen = lambda *a, **k: Reply(b'{"id": "x", "user": {"id": "x"}}')

app.cmd_install()
for name in (".env", "docker/kong.yml"):
    file = work / name
    if name == ".env" or (work / "docker/kong.yml.template").exists():
        raw = file.read_bytes()
        assert b"\r" not in raw, f"{name} has Windows line endings"
        raw.decode("utf-8")
assert any("up -d" in str(c) for c in calls), "it never started the containers"

# Files that Linux containers run must keep Unix line endings in a Windows checkout
for file in [*work.rglob("*.sh"), *work.rglob("*.sql")]:
    assert b"\r\n" not in file.read_bytes(), f"{file.name} has Windows line endings"

print(f"\nOK: {APP} install works here ({sys.platform}, Python {sys.version.split()[0]})")
