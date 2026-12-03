"""Microsoft Edge discovery and driver provisioning for the desktop runtime."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from selenium.webdriver.common.selenium_manager import SeleniumManager

EDGE_DOWNLOAD_URL = "https://www.microsoft.com/edge/download"


def edge_binary():
    if sys.platform == "win32":
        roots = [os.environ.get(key, "") for key in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA")]
        candidates = [Path(root) / "Microsoft/Edge/Application/msedge.exe" for root in roots if root]
    elif sys.platform == "darwin":
        candidates = [Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge")]
    else:
        candidates = [Path(shutil.which("microsoft-edge") or "/usr/bin/microsoft-edge")]
    return next((str(path) for path in candidates if path.is_file()), None)


def detect_edge_version():
    binary = edge_binary()
    if not binary:
        return None
    if sys.platform == "win32":
        import win32api
        info = win32api.GetFileVersionInfo(binary, "\\")
        high, low = info["FileVersionMS"], info["FileVersionLS"]
        version = f"{high >> 16}.{high & 65535}.{low >> 16}.{low & 65535}"
    else:
        version = driver_version(binary)
    return ".".join(version.split(".")[:3]) if version else None


def driver_version(binary):
    import re
    try:
        result = subprocess.run([str(binary), "--version"], capture_output=True, text=True,
                                timeout=10, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        match = re.search(r"\d+\.\d+\.\d+\.\d+", result.stdout)
        return match.group() if result.returncode == 0 and match else None
    except (OSError, subprocess.SubprocessError):
        return None


def version_info():
    version = detect_edge_version()
    return f"Edge {version}" if version else "未检测到 Microsoft Edge"


def install_driver(target_dir, major_version=None, log_callback=None, progress_callback=None):
    binary = edge_binary()
    version = detect_edge_version()
    if not binary or not version:
        raise RuntimeError(f"请先安装 Microsoft Edge：{EDGE_DOWNLOAD_URL}")
    target = Path(target_dir)
    target.mkdir(parents=True, exist_ok=True)
    def report(stage, message, **extra):
        if progress_callback:
            progress_callback({"stage": stage, "message": message, **extra})
    destination = target / ("msedgedriver.exe" if sys.platform == "win32" else "msedgedriver")
    existing_version = driver_version(destination) if destination.is_file() else None
    if existing_version and ".".join(existing_version.split(".")[:3]) == version:
        report("complete", "驱动已就绪，已复用匹配的 EdgeDriver。", status="success", version=existing_version)
        return str(destination)
    report("resolving", "正在从微软获取匹配的 Edge 驱动…")
    result = SeleniumManager().binary_paths([
        "--browser", "edge", "--browser-path", binary, "--avoid-browser-download",
        "--avoid-stats", "--skip-driver-in-path", "--cache-path", str(target / "edge-driver-cache"),
        "--timeout", "60",
    ])
    source = Path(result["driver_path"])
    installed_version = driver_version(source)
    if not installed_version or ".".join(installed_version.split(".")[:3]) != version:
        raise RuntimeError("Edge 驱动版本与浏览器不匹配，请重试环境检查。")
    report("installing", "正在安装 Edge 驱动…", version=installed_version)
    fd, temporary = tempfile.mkstemp(prefix="edge-driver-", dir=target)
    os.close(fd)
    try:
        shutil.copy2(source, temporary)
        os.replace(temporary, destination)
    except PermissionError as exc:
        raise RuntimeError("驱动文件正在使用或无法写入。请退出本工具打开的 Edge 窗口，重启工具后点击「检查环境」重试。") from exc
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    report("complete", "Edge 驱动已准备好。", status="success", version=installed_version)
    return str(destination)
