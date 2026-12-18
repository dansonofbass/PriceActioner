const ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const load=Module._load,resolve=Module._resolveFilename;
Module._load=function(id,...args){if(id==='server-only')return {};return load.call(this,id,...args);};
Module._resolveFilename=function(id,...args){return resolve.call(this,id.startsWith('@/')?path.join(__dirname,'..',id.slice(2)):id,...args);};
const {calculateRisk}=require('../lib/server/risk.ts');
const {parseChoice,assessWithJev}=require('../lib/server/jev.ts');
const {POST}=require('../app/api/analyze/route.ts');
const result={context:{current_price:100,analysis_plan:{primary_timeframe:'4h'},support_resistance:{'4h':{nearest_support:{low:95},nearest_resistance:{low:110}}},volatility:{'4h':{atr_percent:2}},deterministic_evidence:{uncertain:30}},missing_timeframes:[]};
const risk=calculateRisk(result);
assert.equal(risk.downside_to_invalidation_pct,5);assert.equal(risk.upside_to_resistance_pct,10);assert.equal(risk.reward_to_risk,2);
result.context.support_resistance['4h'].nearest_support=null;
assert.equal(calculateRisk(result).reward_to_risk,null);
assert.throws(()=>parseChoice({type:'choice',choice:'fake',confidence:1,probabilities:{wait:1}},{wait:'Wait'}));
assert.throws(()=>parseChoice({type:'choice',choice:'wait',confidence:1,probabilities:{wait:NaN}},{wait:'Wait'}));
(async()=>{
 const prior=process.env.TYPESAFE_API_KEY;delete process.env.TYPESAFE_API_KEY;
 assert.equal((await assessWithJev(result,risk,new AbortController().signal)).status,'not_configured');
 const originalFetch=global.fetch;process.env.TYPESAFE_API_KEY='test-secret';
 global.fetch=async(url,options)=>{
  assert.equal(url,'https://api.typesafe.ai/v1/systemone');assert.equal(options.headers.Authorization,'Bearer test-secret');
  const body=JSON.parse(options.body);assert.equal(body.questions.recommendation.type,'choice');assert.ok(body.state.risk);
  return Response.json({model:'jev-test',answers:{recommendation:{type:'choice',choice:'proceed',confidence:.9,probabilities:{proceed:.97,wait:.01,avoid:.01,insufficient_data:.01}},risk:{type:'choice',choice:'moderate',confidence:.8,probabilities:{low:.05,moderate:.9,high:.04,unknown:.01}}}});
 };
 assert.equal((await assessWithJev(result,risk,new AbortController().signal)).status,'complete');
 global.fetch=async()=>Response.json({answers:{}});
 assert.equal((await assessWithJev(result,risk,new AbortController().signal)).status,'unavailable');
 global.fetch=originalFetch;if(prior===undefined)delete process.env.TYPESAFE_API_KEY;else process.env.TYPESAFE_API_KEY=prior;
 for(const [body,status] of [['{}',400],['{',400],['x'.repeat(4097),413]]){
  const response=await POST(new Request('http://localhost/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body}));assert.equal(response.status,status);
 }
 const denied=await POST(new Request('http://localhost/api/analyze',{method:'POST',headers:{Origin:'https://elsewhere.example','Content-Type':'application/json'},body:'{}'}));assert.equal(denied.status,403);
 console.log('PASS: risk math, unavailable levels, Jev contract and invalid response, missing key, invalid input, size and origin checks');
})().catch(e=>{console.error(e);process.exitCode=1;});
