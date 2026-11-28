import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import { EN_INTERFACE } from '../src/i18n/interfaceCatalog.js';
import { uiText } from '../src/i18n/interfaceText.js';
import { formatLocalDate } from '../src/utils/trainingExecutionReport.js';

assert.equal(uiText('Estado Global del Protocolo','en'),'Global protocol status');
assert.equal(uiText('Estado Global del Protocolo','es'),'Estado Global del Protocolo');
assert.equal(uiText('  Peso ', 'en'), '  Weight ');
assert.equal(uiText('Mi nota personal: no modificar', 'en'), 'Mi nota personal: no modificar');
assert.equal(uiText(undefined,'en'),undefined);
assert.equal(uiText(25,'en'),25);
assert.equal(uiText('Volumen externo (KG·rep)','en'),'External volume (KG·rep)');
assert.equal(uiText('Borrador actualizado (versión 2, revisión 3).','en'),'Draft updated (version 2, revision 3).');
assert.equal(formatLocalDate('2026-11-28','en'),'11/28/2026');
assert.equal(formatLocalDate('2026-11-28'),'28/11/2026');
for(const [key,value] of Object.entries(EN_INTERFACE))assert.ok(key.trim()&&typeof value==='string'&&value.trim(),key);

const failures=[];
let strings=0;
const attributes=new Set(['title','placeholder','aria-label','alt','label','description','eyebrow','contextLabel']);
function inspect(node,file,parent){
 if(!node || typeof node!=='object')return;
 if(node.type==='CallExpression' && node.callee?.name==='uiText' && node.arguments[0]?.type==='StringLiteral'){
  strings++;
  const key=node.arguments[0].value.replace(/\s+/g,' ').trim();
  if(!Object.hasOwn(EN_INTERFACE,key))failures.push(`${file}:${node.loc.start.line}: missing English copy: ${key}`);
 }
 if(node.type==='JSXText'&&node.value.trim().length>1&&/[A-Za-zÀ-ž]/.test(node.value))failures.push(`${file}:${node.loc.start.line}: literal interface text bypasses locale context`);
 if(node.type==='JSXAttribute'&&attributes.has(node.name?.name)&&node.value?.type==='StringLiteral'&&/[A-Za-zÀ-ž]/.test(node.value.value))failures.push(`${file}:${node.loc.start.line}: literal interface attribute bypasses locale context`);
 if(node.type==='JSXAttribute'&&node.name?.name==='value'&&JSON.stringify(node.value).includes('"name":"uiText"')&&(['option','select'].includes(parent?.name?.name)||(parent?.name?.name==='input'&&!parent.attributes.some(attribute=>attribute.name?.name==='readOnly'))))failures.push(`${file}:${node.loc.start.line}: a persisted input/option value must not depend on translation`);
 if(node.type==='ArrayExpression'&&parent?.type==='MemberExpression'&&parent.property?.name==='map'&&node.elements.some(element=>element?.type==='CallExpression'&&element.callee?.name==='uiText'))failures.push(`${file}:${node.loc.start.line}: translate choice labels when rendering, not choice identifiers before mapping`);
 for(const [key,value]of Object.entries(node)){
  if(['loc','extra','comments','leadingComments','trailingComments'].includes(key))continue;
  if(Array.isArray(value))value.forEach(child=>inspect(child,file,node));
  else if(value && typeof value==='object')inspect(value,file,node);
 }
}
function walk(dir){for(const item of readdirSync(dir,{withFileTypes:true})){
 const file=join(dir,item.name);
 if(item.isDirectory())walk(file);
 else if(file.endsWith('.jsx'))inspect(parse(readFileSync(file,'utf8'),{sourceType:'module',plugins:['jsx']}),file);
}}
walk('src/pages');walk('src/components');
assert.deepEqual(failures,[]);
console.log(`PASS interface localization: ${strings} static messages checked, canonical values and user content preserved`);
