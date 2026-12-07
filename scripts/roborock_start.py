"""Starts the Roborock vacuum for the Stauperle 13 kiosk (/api/roborock runs this).

Uses python-roborock, the library behind Home Assistant's Roborock integration. Setup on the
Pi, once, from the project folder:

  python3 -m venv .venv-roborock
  .venv-roborock/bin/pip install python-roborock
  .venv-roborock/bin/python scripts/roborock_start.py login you@example.com

`login` asks Roborock to email a code to your Roborock app account and saves the session to
.roborock.json (git-ignored). After that, `start` starts a clean and prints one JSON line.

Which clean: set ROBOROCK_ROUTINE (in .env.local on the Pi) to the name of a routine made in the
Roborock app, and `start` runs that. Without it, it's the vacuum's default full clean. `routines`
lists the names this account has.

`history` prints the recent cleans (as many as the vacuum keeps, up to HISTORY_MAX) and the
all-time totals. `status` prints what it's doing, its battery, any problem, the dock's bins and tanks, the last
clean and how worn the brushes and filter are; `pause` and `home` (back to the dock) do what they
say. Each prints one JSON line.
"""
import asyncio
import json
import os
import pathlib
import sys

from roborock import RoborockCommand
from roborock.data.containers import UserData
from roborock.devices.device_manager import UserParams, create_device_manager
from roborock.devices.file_cache import FileCache
from roborock.web_api import RoborockApiClient

ROOT = pathlib.Path(__file__).resolve().parent.parent
AUTH_FILE = ROOT / '.roborock.json'
CACHE_FILE = ROOT / '.roborock.cache'  # device list and keys, so a start doesn't refetch them
CONNECT_TIMEOUT = 30  # seconds
HISTORY_MAX = 30  # cleans to fetch, newest first: one request each


async def login(email):
    api = RoborockApiClient(username=email)
    await api.request_code()
    code = input(f'Code from the email sent to {email}: ').strip()
    user_data = await api.code_login(code)
    AUTH_FILE.write_text(json.dumps({'email': email, 'user_data': user_data.as_dict()}))
    AUTH_FILE.chmod(0o600)
    print(f'Saved to {AUTH_FILE}')


async def open_vacuum():
    if not AUTH_FILE.exists():
        raise RuntimeError('Not logged in: run scripts/roborock_start.py login on the Pi')
    auth = json.loads(AUTH_FILE.read_text())
    params = UserParams(username=auth['email'], user_data=UserData.from_dict(auth['user_data']))
    manager = await create_device_manager(params, cache=FileCache(CACHE_FILE))
    vacuums = [d for d in await manager.get_devices() if d.v1_properties]
    if not vacuums:
        await manager.close()
        raise RuntimeError('No Roborock vacuum found on this account')
    return manager, vacuums[0]


async def routines_of(vacuum):
    trait = getattr(vacuum.v1_properties, 'routines', None)
    if trait is None:
        raise RuntimeError('This python-roborock has no routines: .venv-roborock/bin/pip install -U python-roborock')
    return await trait.get_routines()


async def list_routines():
    manager, vacuum = await open_vacuum()
    try:
        for routine in await routines_of(vacuum):
            print(routine.name)
    finally:
        await manager.close()


async def connected(vacuum):
    """Waits for the connection the manager makes in the background; a slow start takes a moment."""
    for _ in range(CONNECT_TIMEOUT * 2):
        if vacuum.is_connected:
            return
        await asyncio.sleep(0.5)
    raise RuntimeError(f'Could not reach {vacuum.name}')


def code_name(code):
    """'main_brush_jammed' → 'Main brush jammed'."""
    if code is None:
        return None
    name = getattr(code, 'display_name', None) or getattr(code, 'name', None) or str(code)
    return name.replace('_', ' ').strip().capitalize()


def percent_left(work, left):
    """How much life is left, from seconds worked and seconds left."""
    if work is None or left is None or work + left <= 0:
        return None
    return max(0, min(100, round(100 * left / (work + left))))


async def status():
    manager, vacuum = await open_vacuum()
    try:
        await connected(vacuum)
        props = vacuum.v1_properties
        st = props.status
        await st.refresh()
        result = {
            'ok': True,
            'name': vacuum.name,
            'state': getattr(st.state, 'name', None),
            'stateLabel': code_name(st.state),
            'battery': st.battery,
            'cleanPercent': getattr(st, 'clean_percent', None),
            'cleanTimeS': st.clean_time,
            'cleanAreaM2': st.square_meter_clean_area,
            'lastCleanAt': getattr(st, 'last_clean_t', None),  # unix s; a fallback for the last clean's start
            'error': code_name(st.error_code) if st.error_code is not None and getattr(st.error_code, 'value', st.error_code) not in (0, None) else None,
            'dockError': code_name(st.dock_error_status) if getattr(st, 'dock_error_status', None) is not None and getattr(st.dock_error_status, 'value', 0) not in (0, None) else None,
            'dock': {},
        }
        for key, attr in (('dustBag', 'dust_bag_status'), ('cleanWater', 'clear_water_box_status'), ('dirtyWater', 'dirty_water_box_status')):
            try:
                value = getattr(st, attr, None)
            except Exception:  # an older or different model: not reported
                value = None
            if value is not None:
                result['dock'][key] = value.name

        try:
            summary = props.clean_summary
            await summary.refresh()
            last = summary.last_clean_record
            if last is not None:
                result['lastClean'] = {
                    'begin': last.begin, 'end': last.end, 'durationS': last.duration,
                    'areaM2': last.square_meter_area, 'complete': bool(last.complete) if last.complete is not None else None,
                }
        except Exception as e:  # the rest is still worth showing
            result['lastCleanError'] = str(e) or type(e).__name__

        try:
            c = props.consumables
            await c.refresh()
            parts = [
                ('Main brush', c.main_brush_work_time, c.main_brush_time_left),
                ('Side brush', c.side_brush_work_time, c.side_brush_time_left),
                ('Filter', c.filter_work_time, c.filter_time_left),
                ('Sensors (clean them)', c.sensor_dirty_time, c.sensor_time_left),
            ]
            result['parts'] = [{'name': n, 'left': percent_left(w, l)} for n, w, l in parts if percent_left(w, l) is not None]
        except Exception as e:
            result['partsError'] = str(e) or type(e).__name__
        return result
    finally:
        await manager.close()


async def history():
    manager, vacuum = await open_vacuum()
    try:
        await connected(vacuum)
        summary = vacuum.v1_properties.clean_summary
        await summary.refresh()
        cleans = []
        for record_id in sorted(summary.records or [], reverse=True)[:HISTORY_MAX]:
            try:
                r = await summary.get_clean_record(record_id)
            except Exception:  # one unreadable clean doesn't spoil the rest
                continue
            if r.begin:
                cleans.append({'begin': r.begin, 'end': r.end, 'durationS': r.duration, 'areaM2': r.square_meter_area,
                               'complete': bool(r.complete) if r.complete is not None else None})
        return {
            'ok': True,
            'totals': {'count': summary.clean_count, 'areaM2': summary.square_meter_clean_area, 'timeS': summary.clean_time},
            'cleans': cleans,
        }
    finally:
        await manager.close()


async def send_command(name):
    manager, vacuum = await open_vacuum()
    try:
        await connected(vacuum)
        await vacuum.v1_properties.command.send(RoborockCommand.APP_PAUSE if name == 'pause' else RoborockCommand.APP_CHARGE)
        return {'ok': True, 'name': vacuum.name}
    finally:
        await manager.close()


async def start():
    wanted = os.environ.get('ROBOROCK_ROUTINE', '').strip()
    manager, vacuum = await open_vacuum()
    try:
        # A routine runs through Roborock's cloud, so there's no need to reach the vacuum itself.
        if wanted:
            routines = await routines_of(vacuum)
            routine = next((r for r in routines if r.name.strip().casefold() == wanted.casefold()), None)
            if routine is None:
                names = ', '.join(r.name for r in routines) or 'none'
                raise RuntimeError(f'No routine called "{wanted}" (there are: {names})')
            await vacuum.v1_properties.routines.execute_routine(routine.id)
            return {'ok': True, 'name': f'{vacuum.name}: {routine.name}'}

        await connected(vacuum)
        await vacuum.v1_properties.command.send(RoborockCommand.APP_START)
        return {'ok': True, 'name': vacuum.name}
    finally:
        await manager.close()


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command == 'login' and len(sys.argv) == 3:
        asyncio.run(login(sys.argv[2]))
    elif command == 'routines':
        asyncio.run(list_routines())
    elif command in ('start', 'status', 'history', 'pause', 'home'):
        run = {'start': start, 'status': status, 'history': history}.get(command, lambda: send_command(command))()
        try:
            print(json.dumps(asyncio.run(run)))
        except Exception as e:  # reported to the kiosk as JSON, not a traceback
            print(json.dumps({'ok': False, 'error': str(e) or type(e).__name__}))
            sys.exit(1)
    else:
        print('Usage: roborock_start.py login <email> | routines | start | status | history | pause | home', file=sys.stderr)
        sys.exit(2)


if __name__ == '__main__':
    main()
