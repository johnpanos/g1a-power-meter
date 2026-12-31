# G1a Power Meter

A GNOME top bar applet for the HP ZBook Ultra G1a (AMD Strix Halo). It shows how many watts the chip is using, how hot it is, and whether something is holding it back.

![The applet with its menu open, showing pretend numbers](docs/menu.png)

## What the top bar says

| Text | Meaning |
| --- | --- |
| `11 W  48°` | Nothing is holding the chip back |
| `48 W  96°  Hot` | It is slowed down by heat |
| `69 W  82°  Capped` | It is at its normal power limit, or at the battery's |
| `46 W  71°  Limit cut` | It is being held well under its usual power limit |
| `55 W  98°  Hot, limit cut` | Both at once |
| `No reading` | This computer doesn't offer the numbers the applet needs |

Click it for chip power, the usual limit, graphics power, temperatures, power mode and power source.

It only reads. It never changes a power limit, and it doesn't need root.

## Install

```bash
git clone https://github.com/johnpanos/g1a-power-meter.git
cd g1a-power-meter
./install.sh
```

Log out and back in, then turn it on:

```bash
gnome-extensions enable g1a-power-meter@local
```

To remove it, run `gnome-extensions uninstall g1a-power-meter@local`.

## What it needs

- A Strix Halo chip, such as the Ryzen AI MAX+ PRO 395, on a Linux kernel whose graphics driver reports `gpu_metrics` version 3.0.
- GNOME Shell 46 to 50. It has been tried on 50 on a real G1a, and on 46 with pretend numbers.

## How far to trust it

- **Watts and temperatures** come straight from the graphics driver and the processor's own sensor.
- **What is holding it back** comes from counters the chip keeps for each limit. AMD doesn't document their unit. They behave like milliseconds, and the applet assumes that. A limit has to be active for more than 5% of the time between two readings to count.
- **The usual limit** is a fixed table, not a reading: 70 W in performance mode, 60 W in balanced and 45 W in power saver. It comes from G1a owners' measurements with HP's 140 W charger. With a smaller charger the real limit is lower. The driver doesn't report the real limits without root.

## Test it without the laptop

```bash
gjs -m tests/test-metrics.js
```

`tests/fake-sys.py` makes a pretend `/sys` folder. Set `G1A_POWER_METER_ROOT` to that folder before starting GNOME Shell, and the applet reads it in place of the real one.
