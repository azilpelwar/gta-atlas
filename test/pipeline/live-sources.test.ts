import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { activeServices, stationsFromGtfs } from '../../pipeline/sources/gtfs.js';
import { broadbandBlocksCsv } from '../../pipeline/sources/broadband.js';

function zip(files: Record<string, string>): Buffer {
  const z = new AdmZip();
  for (const [name, text] of Object.entries(files)) z.addFile(name, Buffer.from(text));
  return z.toBuffer();
}

describe('GTFS stations (D-150)', () => {
  it('picks the first Tuesday with service from calendar and calendar_dates', () => {
    const cal = [{ service_id: 'wk', tuesday: '1', start_date: '20261201', end_date: '20261231' }];
    const removed = [{ service_id: 'wk', date: '20261208', exception_type: '2' }, { service_id: 'x', date: '20261208', exception_type: '1' }];
    expect([...activeServices(cal, [], new Date('2026-12-06T12:00:00Z'))]).toEqual(['wk']);
    expect([...activeServices(cal, removed, new Date('2026-12-06T12:00:00Z'))]).toEqual(['x']);
    // A feed that starts later is read from its first day.
    expect([...activeServices([{ ...cal[0]!, start_date: '20270105', end_date: '20270301' }], [], new Date('2026-12-06T12:00:00Z'))]).toEqual(['wk']);
  });

  it('keeps rapid stations and frequent stops, merges platforms into stations, names modes', () => {
    const times: string[] = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
    // 8 bus departures 07:00–08:45 at stop B1 (frequent); 2 at B2 (not frequent, dropped); subway platform P1 of station S.
    for (let i = 0; i < 8; i++) times.push(`bus${i},07:${String(i * 7).padStart(2, '0')}:00,07:${String(i * 7).padStart(2, '0')}:00,B1,1`);
    times.push('bus0,07:30:00,07:30:00,B2,2', 'bus1,07:40:00,07:40:00,B2,2', 'sub0,06:00:00,06:00:00,P1,1', 'bus2,07:50:00,07:50:00,T1,3');
    const trips = ['route_id,service_id,trip_id', ...[...Array(8).keys()].map((i) => `R,wk,bus${i}`), 'L1,wk,sub0'];
    const feed = zip({
      'routes.txt': 'route_id,route_short_name,route_long_name,route_type\nR,10,Main,3\nL1,1,Line 1 (Yonge),1\n',
      'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20260101,20271231\n',
      'trips.txt': trips.join('\n') + '\n',
      'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station\nB1,Main at First,43.7,-79.4,0,\nB2,Main at Second,43.71,-79.4,0,\nS,Union Station,43.645,-79.38,1,\nP1,Union Platform,43.645,-79.38,0,S\nT1,Dixie Station East Platform A,43.6,-79.6,0,\n',
      'stop_times.txt': times.join('\n') + '\n',
    });
    const rows = stationsFromGtfs({ id: 'f', url: 'https://example.invalid/x.zip', rapid_name_pattern: '^(?!.*\\bGo\\b).+ Station\\b.*Platform', rapid_mode: 'transitway' }, feed, new Date('2026-12-06T12:00:00Z'));
    const by = Object.fromEntries(rows.map((r) => [r.stop_id, r]));
    expect(Object.keys(by).sort()).toEqual(['f_B1', 'f_S', 'f_T1']);
    expect(by.f_B1).toMatchObject({ mode: 'bus', frequent: 1 });
    expect(by.f_S).toMatchObject({ mode: 'subway', frequent: 0, stop_name: 'Union Station' });
    expect(by.f_T1).toMatchObject({ mode: 'transitway', frequent: 0 });
  });
});

describe('ISED broadband blocks (D-151)', () => {
  it('sums pseudo-households per dissemination block, weighted by dwellings, inside the box only', () => {
    const phh = zip({
      'PHH_2021_CSV/PHH-ON.csv':
        'PHH_ID,Type,Pop2021,TDwell2021_TLog2021,URDwell2021_RH2021,DBUID_Ididu,HEXUID_IdUHEX,Pruid_Pridu,Latitude,Longitude\n' +
        '1,1,10,3,3,DB1,H,35,43.70,-79.40\n2,1,10,1,1,DB1,H,35,43.72,-79.40\n3,1,5,2,2,DB2,H,35,43.80,-79.30\n4,1,5,9,9,DB9,H,35,45.50,-75.70\n',
    });
    const speeds = zip({
      'PHH_Speeds_Current-PHH_Vitesses_Actuelles_ON.csv':
        '"PHH_ID","Combined_50_10_Combine","Combined_Max_Threshold-Combine_Seuil_Max"\n1,1,"50_10"\n2,0,"25_5"\n3,0,"10_2"\n4,1,"50_10"\n',
    });
    const csv = broadbandBlocksCsv(phh, speeds, { min_lat: 43.4, max_lat: 44.5, min_lng: -80.1, max_lng: -78.6 });
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('id,technology,lat,lng,max_down_mbps,meets_50_10,share_50_10,dwellings,year');
    expect(lines).toHaveLength(3); // DB9 is outside the GTA box
    const db1 = lines.find((l) => l.startsWith('db_DB1,'))!.split(',');
    expect(db1[1]).toBe('"Best available: 50/10 Mbps or faster"');
    expect(Number(db1[2])).toBeCloseTo(43.705, 5); // dwelling-weighted centre
    expect(db1.slice(5, 8)).toEqual(['1', '75', '4']);
    expect(lines.find((l) => l.startsWith('db_DB2,'))!.split(',').slice(5, 8)).toEqual(['0', '0', '2']);
  });
});
