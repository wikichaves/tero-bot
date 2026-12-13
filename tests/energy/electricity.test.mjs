import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rollingConsumption} from '../../src/lib/energy/rolling-consumption.ts';
import {breakerState} from '../../src/lib/energy/breaker-state.ts';
const now=Date.parse('2026-12-13T15:00:00Z');
const row=(hours,kwh)=>({taken_at:new Date(now-hours*3600000).toISOString(),total_energy_kwh:kwh});
test('measured window and calibration, not extrapolated',()=>{
 const r=rollingConsumption([row(23,100),row(1,110)],now,.5);
 assert.equal(r.kwh,5);assert.equal(r.hours,22);assert.equal(r.gap,true);assert.equal(r.stale,false);
});
test('does not include older or future readings',()=>{
 assert.equal(rollingConsumption([row(25,10),row(2,20),row(-1,30)],now),null);
});
test('counter reset anywhere invalidates the total',()=>{
 const r=rollingConsumption([row(24,100),row(12,1),row(0,110)],now);
 assert.equal(r.kwh,null);assert.equal(r.reset,true);
});
test('missing readings are not zero consumption',()=>{
 assert.equal(rollingConsumption([row(24,null),row(0,10)],now),null);
});
test('stale readings are explicit; zero consumption is valid',()=>{
 const r=rollingConsumption([row(24,10),row(5,10)],now);
 assert.equal(r.kwh,0);assert.equal(r.stale,true);
});
test('invalid calibration is rejected',()=>{
 assert.equal(rollingConsumption([row(24,0),row(0,10)],now,0),null);
});
test('offline does not masquerade as a trip',()=>assert.equal(breakerState(false,[]),'offline'));
test('open relay, fault and closed relay are distinct',()=>{
 assert.equal(breakerState(true,[{code:'switch_1',value:false}]),'open');
 assert.equal(breakerState(true,[{code:'switch',value:true},{code:'fault',value:8}]),'fault');
 assert.equal(breakerState(true,[{code:'switch',value:true},{code:'fault',value:0}]),'closed');
});
test('missing telemetry never confirms recovery',()=>assert.equal(breakerState(true,[]),null));
