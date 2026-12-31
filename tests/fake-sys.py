#!/usr/bin/env python3
"""Makes a pretend /sys so the applet can be tried on any computer.
   fake-sys.py FOLDER heat|cap|both|reduced|ok|battery|broken   keeps the numbers moving until stopped"""
import os, struct, sys, time
root, mode = sys.argv[1], sys.argv[2]
def put(p, s):
    p = os.path.join(root, p); os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + ".new", "wb") as f: f.write(s if isinstance(s, bytes) else s.encode())
    os.replace(p + ".new", p)
watts, temp, grow = {"heat": (47.6, 96.1, (0, 32, 21, 0, 900, 0, 0)), "cap": (69.4, 82, (0, 900, 20, 0, 0, 0, 0)),
    "both": (55.0, 98, (0, 900, 0, 0, 300, 0, 0)), "reduced": (46.2, 71, (0, 900, 0, 0, 0, 0, 0)), "ok": (11.3, 48, (0,)*7), "battery": (39.8, 70, (0, 0, 0, 900, 0, 0, 0)), "broken": (0, 50, (0,)*7)}[mode]
put("class/hwmon/hwmon6/name", "k10temp\n"); put("class/hwmon/hwmon6/temp1_input", f"{int(temp*1000)}\n")
put("class/power_supply/AC/type", "Mains\n"); put("class/power_supply/AC/online", "0\n" if mode == "battery" else "1\n")
put("class/dmi/id/product_name", "HP ZBook Ultra G1a 14 inch Mobile Workstation PC\n"); put("firmware/acpi/platform_profile", "performance\n")
c = [2311, 33581629, 3816842, 2133869, 34003640, 0, 0]; last = time.monotonic()
while True:
    b = bytearray(264); now = time.monotonic(); c = [int(x + g * (now - last)) for x, g in zip(c, grow)]; last = now
    struct.pack_into("<HBB", b, 0, 264, 2 if mode == "broken" else 3, 0); struct.pack_into("<HH", b, 4, 6600, 6900); struct.pack_into("<H", b, 40, 4406)
    struct.pack_into("<I", b, 112, int(watts*1000)); struct.pack_into("<I", b, 124, 3100); struct.pack_into("<HH", b, 170, 65535, 65535)
    struct.pack_into("<7I", b, 228, *c); put("class/drm/card1/device/gpu_metrics", bytes(b)); time.sleep(0.5)
