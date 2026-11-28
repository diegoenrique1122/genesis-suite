import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
const api='https://tmavvpogmyhecocmhrtz.supabase.co';
const key=process.env.GENESIS_REVIEW_PUBLIC_KEY,password=process.env.GENESIS_QA_PASSWORD;
const options={auth:{persistSession:false,autoRefreshToken:false}};
const actors={};
function checked(result){if(result.error)throw Error(result.error.code+': '+result.error.message);return result.data;}
for(const label of ['coach','zero','partial','full','invalid','browser','foreign']){
 const c=createClient(api,key,options);const auth=checked(await c.auth.signInWithPassword({email:process.env['GENESIS_OPTIONAL_'+label.toUpperCase()+'_EMAIL'],password}));
 let id=null;if(label!=='coach')id=checked(await c.from('athletes_profile').select('id').eq('user_id',auth.user.id).single()).id;
 actors[label]={c,id,userId:auth.user.id,token:auth.session.access_token};
}
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64'));
const uploads=[];
async function upload(label,view){const who=actors[label];const path=who.id+'/week_0/'+view+'/qa-optional.png';checked(await who.c.storage.from('athlete_evidence').upload(path,png,{contentType:'image/png'}));uploads.push(path);return path;}
async function complete(label,overrides={}){
 const who=actors[label];const response=await fetch(api+'/functions/v1/genesis-athlete-boundary',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+who.token,'Content-Type':'application/json'},body:JSON.stringify({action:'COMPLETE_ONBOARDING',code:process.env.GENESIS_OPTIONAL_INVITE,fullName:'QA Optional '+label,age:30,weight:80,height:175,gender:'Femenino',goal:'Ganancia Muscular',injuries:'Ninguna',frontPath:null,sidePath:null,backPath:null,legalAccepted:true,...overrides})});
 const body=await response.json();return {status:response.status,body};
}
try{
 let r=await complete('zero');assert.equal(r.body.code,'INVALID_ONBOARDING_INPUT');console.log('PASS incomplete requires explicit defer confirmation');
 r=await complete('zero',{photosDeferred:true,legalAccepted:false});assert.equal(r.body.code,'LEGAL_ACCEPTANCE_REQUIRED');
 r=await complete('zero',{photosDeferred:true});assert.equal(r.body.ok,true,JSON.stringify(r));
 const baseline=checked(await actors.zero.c.from('athlete_photos').select('front_path,side_path,back_path,weight_recorded').eq('athlete_id',actors.zero.id).eq('week_number',0).single());assert.deepEqual(baseline,{front_path:null,side_path:null,back_path:null,weight_recorded:80});console.log('PASS real Edge onboarding with zero photos, legal acceptance and baseline weight');
 const front=await upload('partial','front');r=await complete('partial',{frontPath:front,photosDeferred:true});assert.equal(r.body.ok,true,JSON.stringify(r));console.log('PASS partial photo retained');
 const all={};for(const view of ['front','side','back'])all[view+'Path']=await upload('full',view);
 r=await complete('full',all);assert.equal(r.body.ok,true,JSON.stringify(r));console.log('PASS original three-photo path');
 r=await complete('invalid',{photosDeferred:true,frontPath:123});assert.equal(r.body.code,'INVALID_ONBOARDING_INPUT');
 r=await complete('invalid',{photosDeferred:true,frontPath:actors.invalid.id+'/week_0/front/missing.png'});assert.notEqual(r.body.ok,true);console.log('PASS malformed input and missing private object rejected');
 r=await complete('foreign',{photosDeferred:true,frontPath:front});assert.notEqual(r.body.ok,true);assert.equal(checked(await actors.foreign.c.from('athletes_profile').select('is_onboarded').eq('id',actors.foreign.id).single()).is_onboarded,false);console.log('PASS foreign photo rejected, no activation');
 const notices=checked(await actors.coach.c.from('system_notifications').select('message').eq('type','NEW_ATHLETE'));
 assert.ok(notices.some(n=>n.message.includes('QA Optional zero')&&n.message.includes('0/3')));console.log('PASS coach notification reports actual photo count');
 console.log('Fixture browser athlete: '+actors.browser.id+'; partial athlete: '+actors.partial.id);
}finally{
 // Evidence is immutable to authenticated clients. Remove fixtures and their files
 // through genesis-account-lifecycle with an isolated-review administrator after this check.
 console.log('Uploaded test objects requiring lifecycle cleanup: '+uploads.length);
 for(const who of Object.values(actors))await who.c.auth.signOut();
}
