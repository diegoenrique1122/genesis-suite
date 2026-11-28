import assert from 'node:assert/strict';
import { buildAdminAnalytics } from '../src/services/adminAnalytics.js';

const coaches = [
  { id:'one',full_name:'Coach One',account_status:'ACTIVE',b2b_plan:'ELITE' },
  { id:'two',full_name:'Coach Two',account_status:'ACTIVE',b2b_plan:'IGNICION' },
  { id:'paused',full_name:'Coach Paused',account_status:'SUSPENDED',b2b_plan:'ELITE' },
];
const athletes = [
  { coach_id:'one',b2c_plan:'IGNITION' },
  { coach_id:'one',b2c_plan:'ELITE' },
  { coach_id:'one',b2c_plan:null },
  { coach_id:'paused',b2c_plan:'ELITE' },
  { coach_id:null,b2c_plan:'ELITE' },
];
const all = buildAdminAnalytics(coaches,athletes);
assert.equal(all.managedCount,3,'Suspended-coach and unassigned athletes are outside active-coach analytics');
assert.equal(all.ranked.length,2);
assert.equal(all.withoutAthletes,1);
assert.equal(all.ranked[0].id,'one');
assert.equal(all.plans.find(row=>row.key==='IGNICION').count,1,'Legacy plan aliases share the same category');
assert.equal(all.plans.find(row=>row.key==='SIN_PLAN').count,1,'Unassigned plans must not disappear from the denominator');
assert.equal(all.plans.reduce((total,row)=>total+row.count,0),all.managedCount);
assert.ok(Math.abs(all.plans.reduce((total,row)=>total+row.percent,0)-100)<0.001);
const elite = buildAdminAnalytics(coaches,athletes,'ELITE');
assert.equal(elite.managedCount,3,'B2B filter retains every B2C plan within selected coaches');
assert.equal(buildAdminAnalytics(coaches,athletes,'IGNICION').managedCount,0);
assert.equal(buildAdminAnalytics([],[]).plans.every(row=>row.percent===0),true);
console.log('verify-admin-analytics: OK');
