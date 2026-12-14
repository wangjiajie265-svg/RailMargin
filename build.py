"""Compile one civil day's scheduled GTFS rail departures to a portable offline HTML."""
import argparse
from collections import Counter, defaultdict
import csv
from datetime import date, timedelta
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile, BadZipFile

ROOT = Path(__file__).resolve().parent
DAY = 86400
SNAPSHOT = "b464bcd22711aad44023cbfd381d612246c22a20749a994dac05566058be29e0"
CREDIT = "Jeremy Gao (wensimehrp) · Chinese Railway GTFS · 2026-11-24 · CC BY 4.0"
LINK = "https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261124-112841"


def seconds(value):
    h, m, s = map(int, value.split(":"))
    if not (0 <= h < 168 and 0 <= m < 60 and 0 <= s < 60):
        raise ValueError("Unexpected GTFS timestamp")
    return h*3600 + m*60 + s


def read(z, name, optional=False):
    member = name+".txt"
    if optional and member not in z.namelist():
        return
    if z.getinfo(member).file_size > 256 * 1024**2:
        raise ValueError(f"Table too large: {member}")
    with z.open(member) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline=""))


def active_services(z, day):
    weekdays = "monday tuesday wednesday thursday friday saturday sunday".split()
    regular = list(read(z,"calendar",True))
    changes = defaultdict(list)
    for r in read(z,"calendar_dates",True):
        changes[r["date"]].append((r["service_id"],r["exception_type"]))
    result = defaultdict(list)
    for lag in range(7):
        d = day - timedelta(days=lag)
        key = d.strftime("%Y%m%d")
        ids = {r["service_id"] for r in regular if r["start_date"] <= key <= r["end_date"]
               and r[weekdays[d.weekday()]] == "1"}
        for service, flag in changes[key]:
            if flag not in ("1","2"):
                raise ValueError("Unknown calendar exception")
            (ids.add if flag == "1" else ids.discard)(service)
        for sid in ids:
            result[sid].append(lag)
    return result


def compile_feed(path, day, credit=None):
    with path.open("rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    if sha != SNAPSHOT and not credit:
        raise ValueError("Provide --credit for a custom feed")
    stats = Counter()
    with ZipFile(path) as z:
        if "frequencies.txt" in z.namelist():
            raise ValueError("Frequency feeds require expansion into fixed departures")
        if len({r["agency_timezone"] for r in read(z,"agency")}) != 1:
            raise ValueError("Only one timetable timezone is supported")
        ids = active_services(z, day)
        stations = {r["stop_id"]:r["stop_name"] for r in read(z,"stops")}
        routes = {r["route_id"]:r.get("route_short_name") or r["route_id"]
                  for r in read(z,"routes") if r["route_type"] == "2"}
        trips = {r["trip_id"]:(r.get("trip_short_name") or routes[r["route_id"]], ids[r["service_id"]])
                 for r in read(z,"trips") if r["route_id"] in routes and r["service_id"] in ids}
        groups = defaultdict(list)
        for r in read(z,"stop_times"):
            if r["trip_id"] in trips:
                groups[r["trip_id"]].append((int(r["stop_sequence"]),r["stop_id"],
                    r["arrival_time"],r["departure_time"],
                    int((r.get("pickup_type") or "0") == "0") +
                    2*int((r.get("drop_off_type") or "0") == "0")))

    # Clip each distinct service-day instance, including earlier departures that
    # run past midnight. Do not silently roll invalid timestamps to the next day.
    result, used = [], set()
    for ident, rows in groups.items():
        name, lags = trips[ident]
        rows.sort()
        if len(rows)<2 or len(set(r[0] for r in rows)) != len(rows):
            stats["invalid_sequence"] += 1
            continue
        try:
            stops = [(s, seconds(d if i==0 else a), seconds(a if i==len(rows)-1 else d), flags)
                     for i, (_,s,a,d,flags) in enumerate(rows)]
        except ValueError:
            stats["invalid_time"] += 1
            continue
        if (any(s not in stations or a>d for s,a,d,_ in stops)
                or any(x[2] >= y[1] for x,y in zip(stops,stops[1:]))):
            stats["invalid_order"] += 1
            continue
        for lag in lags:
            start = lag*DAY
            local = [[s,a-start,d-start,flags] for s,a,d,flags in stops
                     if d >= start and a < start+DAY]
            if len(local) < 2:
                continue
            local[0][1] = local[0][2]
            local[-1][2] = local[-1][1]
            if lag:
                stats["overnight_instances"] += 1
            result.append([name,local])
            used.update(r[0] for r in local)
    if not result:
        raise ValueError("No fixed-time rail service that day")
    codes = sorted(used)
    index = {s:i for i,s in enumerate(codes)}
    for _, rows in result:
        for row in rows:
            row[0] = index[row[0]]
    stats.update(stations=len(used), trains=len(result), calls=sum(len(t[1]) for t in result))
    return dict(day=day.isoformat(), sha256=sha, stats=dict(stats),
                credit=CREDIT if sha==SNAPSHOT else credit,
                link=LINK if sha==SNAPSHOT else "", stations=[[stations[s],s] for s in codes],
                trains=result)


def build(data, target):
    app = (ROOT/"web/index.html").read_text(encoding="utf8")
    app = app.replace("/* style.css */", (ROOT/"web/style.css").read_text(encoding="utf8"))
    app = app.replace("<!-- landscape.svg -->", (ROOT/"web/landscape.svg").read_text(encoding="utf8"))
    for name in ("solver.js","app.js"):
        app = app.replace("/* "+name+" */", (ROOT/"web"/name).read_text(encoding="utf8"))
    packed = json.dumps(data,ensure_ascii=False,separators=(",",":")).replace("<",r"\u003c")
    target.parent.mkdir(parents=True, exist_ok=True)
    license_text = (ROOT/"LICENSE").read_text(encoding="utf8")
    app = app.replace("<html lang=\"zh-CN\">", '<html lang="zh-CN">\n<!-- Code only:\n'+license_text+'-->')
    target.write_text(app.replace("/* DATA */", packed), encoding="utf8", newline="\n")


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("feed",type=Path)
    parser.add_argument("--date",type=date.fromisoformat,required=True)
    parser.add_argument("--credit")
    parser.add_argument("--out",type=Path,default=Path("dist/RailMargin.html"))
    parser.add_argument("--json",type=Path,help="Also save the normalized timetable for benchmarks")
    args = parser.parse_args()
    try:
        payload = compile_feed(args.feed,args.date,args.credit)
        print(payload["stats"])
        if args.json:
            args.json.parent.mkdir(parents=True,exist_ok=True)
            args.json.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":")),encoding="utf8")
        build(payload,args.out)
    except (OSError, ValueError, BadZipFile, KeyError) as exc:
        parser.error(str(exc))
