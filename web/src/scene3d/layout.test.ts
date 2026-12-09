import { describe, expect, it } from 'vitest';
import {
  BOX_LOD_ABOVE,
  PER_RACK,
  alertsByDevice,
  devicePool,
  fanSpin,
  layoutFleet,
  poolHost,
  sceneSummary,
  signalPrefix,
  stateVisual,
  type SceneDevice,
} from './layout';
import { detailRows, readingAge } from './detail';

const nowSec = 1_765_000_000;
const dev = (id: string, over: Partial<SceneDevice> = {}, tel: Record<string, unknown> = {}): SceneDevice => ({
  id,
  name: id,
  status: 'ONLINE',
  issues: [],
  telemetry: { ts: nowSec - 10, hashrate_hs: 1e12, temperature: 55, fan_rpm: 4500, ...tel },
  ...over,
});
const fleet = (n: number) => Array.from({ length: n }, (_, i) => dev(`m-${String(i).padStart(3, '0')}`));

describe('state -> visual', () => {
  it('maps each state to its token, LED intensity and treatment', () => {
    expect(stateVisual('ok')).toMatchObject({ color: { token: '--scene-ok' }, emissive: 0.6, pulse: null, dim: false, hatched: false });
    expect(stateVisual('warn')).toMatchObject({ color: { token: '--scene-attention' }, pulse: [0.5, 1] });
    expect(stateVisual('down')).toMatchObject({ color: { token: '--scene-offline' }, emissive: 0.7, pulse: null, dim: true });
    expect(stateVisual('nodata')).toMatchObject({ color: { token: '--scene-nodata' }, emissive: 0, hatched: true });
  });

  it('uses the same state rules as the 2D view', () => {
    const l = layoutFleet([
      dev('a'),
      dev('b', { issues: ['high_temperature'] }),
      dev('c', { status: 'OFFLINE' }),
      dev('d', { telemetry: {} }),
    ]);
    expect(l.units.map((u) => u.visual.state)).toEqual(['ok', 'warn', 'down', 'nodata']);
    expect(l.counts).toEqual({ ok: 1, warn: 1, down: 1, nodata: 1 });
  });
});

describe('fan spin comes only from real rpm', () => {
  it('scales and caps, stops when absent or the machine is down', () => {
    expect(fanSpin(3000, 'ok')).toBe(1);
    expect(fanSpin(9000, 'ok')).toBe(2);
    expect(fanSpin(0, 'ok')).toBe(0);
    expect(fanSpin(null, 'ok')).toBe(0);
    expect(fanSpin(undefined, 'warn')).toBe(0);
    expect(fanSpin('abc', 'ok')).toBe(0);
    expect(fanSpin(4500, 'down')).toBe(0);
    expect(fanSpin(4500, 'nodata')).toBe(0);
  });
});

describe('layout scales from 3 to 400 machines', () => {
  it('3 machines: one rack, one shelf, full detail', () => {
    const l = layoutFleet(fleet(3));
    expect(l.racks).toHaveLength(1);
    expect(l.racks[0].shelves).toBe(1);
    expect(l.lod).toBe('full');
    expect(l.bounds.radius).toBeGreaterThan(0);
  });

  it('positions are unique and inside the bounds at every size', () => {
    for (const n of [3, 20, 21, 61, 120, 400]) {
      const l = layoutFleet(fleet(n));
      expect(l.units).toHaveLength(n);
      expect(l.racks).toHaveLength(Math.ceil(n / PER_RACK));
      const keys = new Set(l.units.map((u) => u.position.join(',')));
      expect(keys.size).toBe(n);
      for (const u of l.units) {
        for (let k = 0; k < 3; k++) {
          expect(u.position[k]).toBeGreaterThanOrEqual(l.bounds.min[k] - 1e-9);
          expect(u.position[k]).toBeLessThanOrEqual(l.bounds.max[k] + 1e-9);
        }
      }
    }
  });

  it('drops fine parts above the box LOD threshold', () => {
    expect(layoutFleet(fleet(BOX_LOD_ABOVE)).lod).toBe('full');
    expect(layoutFleet(fleet(BOX_LOD_ABOVE + 1)).lod).toBe('box');
  });

  it('keeps a machine in place when its state changes', () => {
    const a = layoutFleet([dev('x'), dev('y'), dev('z')]);
    const b = layoutFleet([dev('x'), dev('y', { status: 'OFFLINE' }), dev('z')]);
    expect(b.units.find((u) => u.id === 'y')!.position).toEqual(a.units.find((u) => u.id === 'y')!.position);
  });

  it('empty fleet does not throw', () => {
    const l = layoutFleet([]);
    expect(l.units).toHaveLength(0);
    expect(Number.isFinite(l.bounds.radius)).toBe(true);
  });
});

describe('hashrate bar only from measured values', () => {
  it('relative to the fleet max; null when not measured or machine down', () => {
    const l = layoutFleet([
      dev('a', {}, { hashrate_hs: 2e12 }),
      dev('b', {}, { hashrate_hs: 1e12 }),
      dev('c', {}, { hashrate_hs: null }),
      dev('d', { status: 'OFFLINE' }, { hashrate_hs: 1e12 }),
    ]);
    const f = Object.fromEntries(l.units.map((u) => [u.id, u.hashFrac]));
    expect(f).toEqual({ a: 1, b: 0.5, c: null, d: null });
  });
});

describe('pool links exist only where the data has them', () => {
  it('normalizes stratum URLs to a host', () => {
    expect(poolHost('stratum+tcp://Solo.CKPool.org:3333')).toBe('solo.ckpool.org');
    expect(poolHost('solo.ckpool.org')).toBe('solo.ckpool.org');
    expect(poolHost('stratum+ssl://user.worker@pool.example.com:443/path')).toBe('pool.example.com');
    expect(poolHost('')).toBeNull();
    expect(poolHost('   ')).toBeNull();
    expect(poolHost(null)).toBeNull();
  });

  it('uses device.pool only; null or absent pool means no link', () => {
    expect(devicePool(dev('a', { pool: { provider_id: 'ckpool', label: 'CKPool Solo', host: 'solo.ckpool.org' } }))).toEqual({
      key: 'ckpool',
      label: 'CKPool Solo',
    });
    expect(devicePool(dev('b', { pool: { provider_id: 'unknown', label: 'x.local', host: 'x.local:3333' } }))).toEqual({
      key: 'x.local',
      label: 'x.local',
    });
    expect(devicePool(dev('c', { pool: null }, { pool_url: 'solo.ckpool.org' }))).toBeNull();
    expect(devicePool(dev('d', {}, { pool_url: 'stratum+tcp://solo.ckpool.org:3333' }))).toBeNull();
  });

  it('groups machines per pool and draws one link each; none without pool', () => {
    const ck = { provider_id: 'ckpool', label: 'CKPool Solo', host: 'solo.ckpool.org' };
    const l = layoutFleet([
      dev('a', { pool: ck }),
      dev('b', { pool: ck }),
      dev('c', { status: 'OFFLINE', pool: { provider_id: 'unknown', label: 'public-pool.io', host: 'public-pool.io:21496' } }),
      dev('d', { pool: null }),
      dev('e'),
    ]);
    expect(l.pools.map((p) => [p.key, p.label, p.deviceIds])).toEqual([
      ['ckpool', 'CKPool Solo', ['a', 'b']],
      ['public-pool.io', 'public-pool.io', ['c']],
    ]);
    expect(l.poolLinks.map((k) => [k.ids, k.active])).toEqual([
      [['a'], true],
      [['b'], true],
      [['c'], false],
    ]);
  });

  it('no agent node or links until the backend sends agent_managed', () => {
    expect(layoutFleet(fleet(3), { agent: { alive: true } }).agent).toBeNull();
    const l = layoutFleet([dev('a', { agent_managed: true }), dev('b', { agent_managed: false })], { agent: { alive: true } });
    expect(l.agent).toMatchObject({ alive: true });
    expect(l.agentLinks.map((k) => k.ids)).toEqual([['a']]);
    // Agente morto: o nó aparece (LED de offline), mas nenhuma ligação é desenhada.
    const dead = layoutFleet([dev('a', { agent_managed: true })], { agent: { alive: false } });
    expect(dead.agent).toMatchObject({ alive: false });
    expect(dead.agentLinks).toHaveLength(0);
  });
});

describe('links stay legible at scale', () => {
  it('above 40 machines links are merged per rack and destination, never invented', () => {
    const ck = { provider_id: 'ckpool', label: 'CKPool', host: 'solo.ckpool.org' };
    const pp = { provider_id: 'pp', label: 'Public', host: 'public-pool.io' };
    const devs = Array.from({ length: 45 }, (_, i) =>
      dev(`m-${String(i).padStart(3, '0')}`, { pool: i === 44 ? null : i % 2 ? pp : ck, status: i < 20 ? 'OFFLINE' : 'ONLINE' }),
    );
    const l = layoutFleet(devs);
    // 3 racks (20/20/5) x pools present in each rack.
    expect(l.poolLinks.length).toBeLessThanOrEqual(6);
    const covered = l.poolLinks.flatMap((k) => k.ids).sort();
    expect(covered).toEqual(devs.filter((d) => d.pool).map((d) => d.id).sort());
    // Rack 0 is all OFFLINE: its links are faint.
    const rack0 = l.poolLinks.filter((k) => k.ids.every((id) => Number(id.slice(2)) < 20));
    expect(rack0.length).toBeGreaterThan(0);
    expect(rack0.every((k) => !k.active)).toBe(true);
  });
});

describe('alerts become markers only on an exact device id', () => {
  it('matches equal non-empty ids; everything else is counted as unmatched', () => {
    const ids = new Set(['a', 'b']);
    const { byDevice, unmatched } = alertsByDevice(
      [
        { id: 1, device_id: 'a', severity: 'WARN', message: 'x' },
        { id: 2, device_id: '', severity: 'CRIT', message: 'b: quente' },
        { id: 3, device_id: 'zzz', severity: 'CRIT' },
        { id: 4, device_id: null, severity: 'INFO', message: 'a' },
        { id: 5, device_id: 'a', severity: 'CRIT' },
      ],
      ids,
    );
    expect(byDevice.get('a')?.map((a) => a.id)).toEqual([1, 5]);
    expect(byDevice.has('b')).toBe(false);
    expect(unmatched).toBe(3);
  });

  it('a unit carries its worst alert level', () => {
    const l = layoutFleet([dev('a'), dev('b')], {
      alerts: [
        { id: 1, device_id: 'a', severity: 'WARN' },
        { id: 2, device_id: 'a', severity: 'CRIT' },
        { id: 3, device_id: '', severity: 'CRIT', message: 'b' },
      ],
    });
    expect(l.units[0].alertLevel).toBe('crit');
    expect(l.units[1].alertLevel).toBeNull();
    expect(l.unmatchedAlerts).toBe(1);
  });
});

describe('detail rows never invent a value', () => {
  it('missing values are null, a measured 0 rpm stays 0', () => {
    const rows = Object.fromEntries(
      detailRows(dev('a', {}, { hashrate_hs: null, temperature: null, fan_rpm: 0, power_watts: undefined })).map((r) => [r.key, r.value]),
    );
    expect(rows.hashrate).toBeNull();
    expect(rows.asic).toBeNull();
    expect(rows.power).toBeNull();
    expect(rows.fan).toBe('0');
    expect(rows.pool).toBeNull();
  });

  it('formats measured values like the 2D table, with units', () => {
    const rows = detailRows(dev('a', { pool: { provider_id: 'ckpool', label: 'CKPool Solo', host: 'solo.ckpool.org' } }, { hashrate_hs: 1.15e12, temperature: 56.3, temp_vreg: 61, power_watts: 17.3, fan_rpm: 4520 }));
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.hashrate).toMatchObject({ value: '1,15', unit: 'TH/s' });
    expect(by.asic).toMatchObject({ value: '56,3', unit: '°C' });
    expect(by.vreg.value).toBe('61,0');
    expect(by.fan.value).toBe('4.520');
    expect(by.pool.value).toBe('CKPool Solo');
  });

  it('age says "nunca" for a machine that never reported', () => {
    expect(readingAge(dev('a', { telemetry: {} }), nowSec * 1000)).toBe('nunca');
    expect(readingAge(dev('a'), nowSec * 1000)).toBe('há 10 s');
  });
});

describe('honest telemetry: stale or lost readings never look live', () => {
  const now = nowSec * 1000;
  it('a lost/old frame freezes every unit: no spin, no pulse, dimmed', () => {
    const devs = [dev('a'), dev('b', { issues: ['high_temperature'] })];
    const live = layoutFleet(devs, { nowMs: now });
    expect(live.units.map((u) => [u.fanSpin > 0, u.visual.pulse != null, u.stale])).toEqual([
      [true, false, false],
      [true, true, false],
    ]);
    const frozen = layoutFleet(devs, { nowMs: now, lastKnown: true });
    expect(frozen.lastKnown).toBe(true);
    for (const u of frozen.units) {
      expect(u.fanSpin).toBe(0);
      expect(u.visual.pulse).toBeNull();
      expect(u.visual.dim).toBe(true);
      expect(u.stale).toBe(true);
    }
  });

  it('per device: ts older than STALE_AFTER_SEC, or in the future, is not live', () => {
    const l = layoutFleet(
      [
        dev('fresh'),
        dev('old', {}, { ts: nowSec - 400 }),
        dev('future', {}, { ts: nowSec + 3600 }),
      ],
      { nowMs: now },
    );
    const by = Object.fromEntries(l.units.map((u) => [u.id, u]));
    expect(by.fresh.stale).toBe(false);
    expect(by.old.stale).toBe(true);
    expect(by.old.fanSpin).toBe(0);
    expect(by.future.stale).toBe(true);
  });

  it('the summary carries the "última leitura" prefix', () => {
    const l = layoutFleet([dev('a')], { lastKnown: true });
    expect(sceneSummary(l, false, signalPrefix(true, 'há 3 min'))).toMatch(/^última leitura · quadro há 3 min\. Vista 3D/);
    expect(signalPrefix(false, 'há 3 min')).toBe('');
  });

  it('reading age goes through freshness(): a future ts is unknown, never "agora"', () => {
    expect(readingAge(dev('a', {}, { ts: nowSec + 3600 }), now)).toBe('idade desconhecida');
  });
});

describe('0 vs null on machines that are not reporting', () => {
  it('OFFLINE: backend zeros and stale fan rpm render as "—"; last known hashrate is labelled', () => {
    const rows = Object.fromEntries(
      detailRows(
        dev('x', { status: 'OFFLINE' }, { hashrate_hs: 0, fan_rpm: 5000, power_watts: 0, temperature: 40, last_known_hashrate_hs: 1.1e12 }),
      ).map((r) => [r.key, r]),
    );
    expect(rows.hashrate).toMatchObject({ label: 'Hashrate (último conhecido)', value: '1,10', unit: 'TH/s' });
    expect(rows.fan.value).toBeNull();
    expect(rows.power.value).toBeNull();
    expect(rows.asic.value).toBeNull();
  });

  it('OFFLINE without last known hashrate shows "—", not 0.00 H/s', () => {
    const rows = detailRows(dev('x', { status: 'OFFLINE' }, { hashrate_hs: 0 }));
    expect(rows.find((r) => r.key === 'hashrate')?.value).toBeNull();
  });
});

describe('summary text', () => {
  it('names every state in words, and the demo label first in demo', () => {
    const l = layoutFleet([dev('a'), dev('b', { status: 'OFFLINE' })]);
    expect(sceneSummary(l)).toBe('Vista 3D: 2 máquinas, 1 nominal, 0 em atenção, 1 offline, 0 sem dados');
    expect(sceneSummary(l, true)).toMatch(/^DEMONSTRAÇÃO, dados fictícios\. Vista 3D/);
  });
});

describe('default camera framing', () => {
  it('with pools and agent behind the hall, every machine stays in frame at the home pose', async () => {
    const THREE = await import('three');
    const ck = { provider_id: 'ckpool', host: 'solo.ckpool.org', label: 'CKPool Solo', kind: 'solo' as const, chain: 'btc', has_stats_api: true };
    const br = { provider_id: 'braiins', host: 'stratum.braiins.com', label: 'Braiins Pool', kind: 'pool' as const, chain: 'btc', has_stats_api: true };
    const l = layoutFleet(
      [
        dev('a', { pool: ck, agent_managed: true }),
        dev('b', { pool: ck, agent_managed: true }),
        dev('c', { pool: br, status: 'OFFLINE' }),
        dev('d', { pool: null }, { ts: null }),
      ],
      { agent: { alive: true, last_seen: nowSec } },
    );
    // Same math as homePose in FleetScene3D: fov 35, 0.68 x fit, polar 60, azimuth 45.
    const DEG = Math.PI / 180;
    const fit = Math.max(4, l.bounds.radius / Math.sin(17.5 * DEG));
    const target = new THREE.Vector3(...l.bounds.focus);
    const cam = new THREE.PerspectiveCamera(35, 900 / 504, 0.1, 2000);
    cam.position.copy(target.clone().add(new THREE.Vector3().setFromSphericalCoords(fit * 0.68, 60 * DEG, 45 * DEG)));
    cam.lookAt(target);
    cam.updateMatrixWorld();
    for (const u of l.units) {
      const v = new THREE.Vector3(u.position[0], u.position[1] + 0.12, u.position[2] + 0.42).project(cam);
      expect(Math.abs(v.x), u.id).toBeLessThan(0.9);
      expect(Math.abs(v.y), u.id).toBeLessThan(0.9);
    }
  });
});
