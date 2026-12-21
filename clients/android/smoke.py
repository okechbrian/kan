"""Only for an empty CI emulator. Never pair, create a business or change a real phone."""
import os
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "com.pwata.kan.preview"


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=90).strip()


def launch():
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")


def expect_setup():
    deadline = time.monotonic() + 100
    labels = []
    while time.monotonic() < deadline:
        time.sleep(2)
        adb("shell", "uiautomator", "dump", "/sdcard/kan.xml")
        data = adb("exec-out", "cat", "/sdcard/kan.xml")
        if not data.startswith("<?xml"):
            continue
        labels = [n.get("text", "") + " " + n.get("content-desc", "") for n in ET.fromstring(data).iter()]
        if "Join existing shop" in " ".join(labels):
            return
    raise RuntimeError("Setup unavailable: " + str(labels)[:600])


if os.environ.get("GITHUB_ACTIONS") != "true" or adb("shell", "getprop", "ro.kernel.qemu") != "1":
    sys.exit("This test requires a disposable CI emulator")
adb("install", sys.argv[1])
launch()
expect_setup()
print("Online setup reached", flush=True)
# Give the initial worker time to persist all till pages and dependent chunks.
time.sleep(45)
adb("shell", "svc", "wifi", "disable")
adb("shell", "svc", "data", "disable")
adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
time.sleep(5)
if "enabled" != adb("shell", "cmd", "connectivity", "airplane-mode"):
    raise RuntimeError("Could not confirm airplane mode")
launch()
expect_setup()
print("Offline restart passed", flush=True)
adb("install", "-r", sys.argv[1])
launch()
expect_setup()
print("Same-version reinstall retained offline setup", flush=True)
