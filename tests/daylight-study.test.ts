import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateSunlight,validWindowStudy} from '../src/core/daylight-study.ts';

const south={room:'卧室',latitude:40,longitude:120,bearing:180};
test('北半球夏至午间向南直射，冬至较低可能受同方向遮挡，午夜无直射',()=>{
  const winter=estimateSunlight({...south,distance:10,rise:6},'2025-12-21','12:00');
  const summer=estimateSunlight({...south,distance:10,rise:6},'2025-06-21','12:00');
  assert.ok(winter.altitude>25 && winter.altitude<28);
  assert.equal(winter.state,'blocked');assert.equal(summer.state,'possible');
  assert.equal(estimateSunlight(south,'2025-06-21','00:10').state,'night');
  assert.equal(estimateSunlight({...south,bearing:0},'2025-12-21','12:00').state,'behind');
});
test('未填遮挡条件及无效日期不产生已核实的结论',()=>{
  assert.equal(estimateSunlight(south,'2024-02-29','12:00').state,'unknown');
  assert.throws(()=>estimateSunlight(south,'2025-02-29','12:00'));
  assert.equal(validWindowStudy({...south,distance:0,rise:4}),false);
  assert.equal(validWindowStudy({...south,latitude:100}),false);
});
