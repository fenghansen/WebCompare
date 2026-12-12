import test from 'node:test';
import assert from 'node:assert/strict';
import {makeViewState, normalizeViewState, tonePatch, viewForShare, hasPanelTone} from '../src/state.js';

const edit=(state,index,key,value)=>normalizeViewState({...state,...tonePatch(state,index,key,value)},4);

test('a single-panel edit survives sharing and preserves other settings',()=>{
  const state=normalizeViewState({layout:'2x2',panels:[{rotation:1,flip_y:true}],gamma:1.2},4);
  const changed=edit(edit(edit(state,3,'exposure',.03),3,'gamma',.98),3,'gain',2.5);
  assert.equal(state.panels.length,1);
  assert.equal(changed.exposure,0);
  assert.equal(changed.gamma,1.2);
  assert.equal(changed.gain,4);
  assert.deepEqual(changed.panels[0],state.panels[0]);
  assert.ok(!hasPanelTone(changed.panels.slice(0,3)));
  assert.deepEqual(changed.panels[3],{...changed.panels[1],exposure:.03,gamma:.98,gain:2.5});
  assert.deepEqual(viewForShare(JSON.parse(JSON.stringify(changed)),4,1),changed);
});
test('a global change clears just that field and a return to baseline resumes inheritance',()=>{
  const state=edit(edit(edit(makeViewState(),0,'exposure',-1),2,'gamma',1.23),2,'exposure',1);
  const before=structuredClone(state);
  const global=edit(state,null,'exposure',.25);
  assert.deepEqual(state,before);
  assert.equal(global.exposure,.25);
  assert.ok(global.panels.every(p=>!('exposure' in p)));
  assert.equal(global.panels[2].gamma,1.23);
  assert.equal(hasPanelTone(edit(global,2,'gamma',1).panels),false);
});
test('old views inherit global values, malformed overrides are bounded or ignored',()=>{
  const view=normalizeViewState({panels:[{}, {exposure:null,gamma:Infinity,gain:'1'}, {exposure:-42,gamma:100,gain:0}]},3);
  assert.deepEqual(view.panels[1],view.panels[0]);
  assert.deepEqual(view.panels[2],{...view.panels[0],exposure:-8,gamma:4,gain:1});
});
