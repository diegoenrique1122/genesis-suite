// EVAL · Inventario de controles activos (botones, enlaces de acción, tarjetas navegables, pestañas, menús, selects que cambian
// estado, interruptores y acciones de formulario) por perfil y aplicación, a partir del código real (AST de cada .jsx).
//   node tools/audit/controls-inventory.mjs [--refresh-catalog] [--out docs/audits]
// --refresh-catalog lee (solo lectura) el catálogo del proyecto de revisión vinculado con la CLI: seguridad de cada RPC y políticas
// RLS por tabla; se guarda en .lab/eval/catalog-review.json y se reutiliza. Nunca consulta producción.
// Columnas: perfil; pantalla/ubicación; texto ES/EN; visibilidad; acción/manejador; destino/RPC; datos lee/modifica; permiso servidor;
// estados entrada/salida; confirmación; error; duplicidad; evidencia y decisión. Las decisiones manuales están en controls-decisions.mjs;
// el resto queda «CONSERVAR (por defecto)» y lo dice: no se declara revisado lo que no se revisó.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';
import { decisionFor } from './controls-decisions.mjs';

const traverse = traverseModule.default ?? traverseModule;
const REPO = resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const OUT = resolve(REPO, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'docs/audits');
const CATALOG = resolve(REPO, '.lab/eval/catalog-review.json');

const walk = (dir, ext) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return walk(path, ext);
  return ext.some((e) => entry.name.endsWith(e)) ? [path] : [];
});
const rel = (path) => relative(REPO, path).replace(/\\/g, '/');
const squash = (text, max = 160) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const parseFile = (source) => parse(source, { sourceType: 'module', plugins: ['jsx'], errorRecovery: true });

// ------------------------------------------------------------------ catálogo de revisión (solo lectura)
async function refreshCatalog() {
  const { rowsStaging } = await import('../../scripts/lab/f0-lib.mjs');
  const functions = rowsStaging(`select p.proname as name, bool_or(p.prosecdef) as definer,
      bool_or(pg_get_functiondef(p.oid) ~ '42501|insufficient_privilege') as denies,
      bool_or(pg_get_functiondef(p.oid) ~ 'auth\\.uid\\(\\)') as uid,
      bool_or(has_function_privilege('anon', p.oid, 'execute')) as anon,
      bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authenticated
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' group by p.proname`);
  const policies = rowsStaging(`select schemaname || '.' || tablename as t, cmd, count(*)::int as n from pg_policies
    where schemaname in ('public', 'storage') group by 1, 2 order by 1, 2`);
  const rls = rowsStaging(`select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'`);
  const catalog = { at: new Date().toISOString(), project: 'review', functions, policies, rls };
  mkdirSync(dirname(CATALOG), { recursive: true });
  writeFileSync(CATALOG, JSON.stringify(catalog, null, 2));
  return catalog;
}
const catalog = args.includes('--refresh-catalog') ? await refreshCatalog() : (existsSync(CATALOG) ? JSON.parse(readFileSync(CATALOG, 'utf8')) : null);
const fnSecurity = new Map((catalog?.functions ?? []).map((f) => [f.name, f]));
const tablePolicies = new Map();
for (const p of catalog?.policies ?? []) {
  const list = tablePolicies.get(p.t) ?? [];
  list.push(`${p.cmd} ${p.n}`);
  tablePolicies.set(p.t, list);
}
const tableRls = new Map((catalog?.rls ?? []).map((r) => [r.t, r.rls]));
function rpcPermission(name) {
  const f = fnSecurity.get(name);
  if (!catalog) return 'catálogo no leído';
  if (!f) return `RPC ${name}: no existe en el catálogo de revisión`;
  return `${f.definer ? 'SECURITY DEFINER' : 'INVOKER'}${f.uid ? ' · auth.uid()' : ''}${f.denies ? ' · rechaza 42501' : ''} · anon ${f.anon ? 'sí' : 'no'}`;
}
function tablePermission(table) {
  if (!catalog) return 'catálogo no leído';
  const key = table.includes('.') ? table : `public.${table}`;
  const policies = tablePolicies.get(key);
  return `RLS ${tableRls.get(key) === false ? 'DESACTIVADA' : 'activa'}${policies ? ` (${policies.join(', ')})` : ' (sin políticas: solo servidor)'}`;
}

// ------------------------------------------------------------------ servicios: método → RPC/tablas
const SERVICE_FILES = [...walk(resolve(REPO, 'src/services'), ['.js']), ...walk(resolve(REPO, 'src/utils'), ['.js']), resolve(REPO, 'src/supabaseClient.js')].filter(existsSync);
const serviceEffects = new Map();
function effectsOf(source) {
  const rpcs = new Set(); const reads = new Set(); const writes = new Set(); const edge = new Set(); const storage = new Set(); const nav = new Set();
  for (const m of source.matchAll(/\.rpc\(\s*['"`]([\w]+)['"`](?:\s*,\s*\{[^}]*?p_action\s*:\s*['"`]([A-Z_]+)['"`])?/g)) rpcs.add(m[2] ? `${m[1]}:${m[2]}` : m[1]);
  for (const m of source.matchAll(/\.from\(\s*['"`]([\w.]+)['"`]\s*\)\s*\.(select|insert|update|upsert|delete)/g)) (m[2] === 'select' ? reads : writes).add(m[2] === 'select' ? m[1] : `${m[1]}:${m[2]}`);
  for (const m of source.matchAll(/functions\.invoke\(\s*['"`]([\w-]+)['"`]/g)) edge.add(m[1]);
  for (const m of source.matchAll(/storage\s*\.from\(\s*['"`]([\w-]+)['"`]\s*\)\s*\.(upload|remove|createSignedUrl|getPublicUrl|list|download)/g)) storage.add(`${m[1]}:${m[2]}`);
  for (const m of source.matchAll(/navigate\(\s*(['"`])([^'"`]*)\1/g)) nav.add(m[2]);
  for (const m of source.matchAll(/(?:window\.location\.(?:href|assign)|location\.assign)\s*\(?=?\s*['"`]([^'"`]+)/g)) nav.add(m[1]);
  return { rpcs, reads, writes, edge, storage, nav };
}
for (const file of SERVICE_FILES) {
  const source = readFileSync(file, 'utf8');
  let ast;
  try { ast = parseFile(source); } catch { continue; }
  traverse(ast, {
    enter(path) {
      const node = path.node;
      let name = null; let body = null;
      if (path.isFunctionDeclaration() && node.id) { name = node.id.name; body = node; }
      else if (path.isVariableDeclarator() && node.id.type === 'Identifier' && node.init && /Function|Arrow/.test(node.init.type)) { name = node.id.name; body = node.init; }
      else if ((path.isObjectMethod() || path.isClassMethod()) && node.key?.type === 'Identifier') { name = node.key.name; body = node; }
      else if (path.isObjectProperty() && node.key?.type === 'Identifier' && node.value && /Function|Arrow/.test(node.value.type)) { name = node.key.name; body = node.value; }
      if (!name || !body) return;
      const e = effectsOf(source.slice(body.start, body.end));
      const prev = serviceEffects.get(name);
      if (prev) for (const key of Object.keys(e)) for (const v of e[key]) prev[key].add(v);
      else serviceEffects.set(name, e);
    },
  });
}
// Resolución transitiva dentro de los servicios (una función de servicio que llama a otra).
for (let round = 0; round < 3; round += 1) {
  for (const file of SERVICE_FILES) {
    const source = readFileSync(file, 'utf8');
    for (const [name, e] of serviceEffects) {
      const decl = source.match(new RegExp(`(?:function\\s+${name}\\s*\\(|\\b${name}\\s*[:=]\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*=>|\\w+\\s*=>))`));
      if (!decl) continue;
      const start = decl.index; const chunk = source.slice(start, start + 4000);
      for (const m of chunk.matchAll(/\b([a-zA-Z_]\w+)\s*\(/g)) {
        const callee = serviceEffects.get(m[1]);
        if (callee && m[1] !== name) for (const key of Object.keys(e)) for (const v of callee[key]) e[key].add(v);
      }
    }
  }
}

// ------------------------------------------------------------------ páginas → ruta y perfil
const ROUTES = {
  'src/pages/Login.jsx': { route: '/', profile: 'Público' },
  'src/pages/RegisterCoach.jsx': { route: '/register/coach', profile: 'Público (registro de coach)' },
  'src/pages/RegisterAthlete.jsx': { route: '/register/athlete', profile: 'Público (registro de atleta)' },
  'src/pages/SuperAdminDashboard.jsx': { route: '/super-admin', profile: 'Super Admin' },
  'src/pages/CoachDashboard.jsx': { route: '/coach', profile: 'Coach (licencia) · Super Admin en modo coach' },
  'src/pages/CoachSettings.jsx': { route: '/coach/settings', profile: 'Coach (licencia) · Super Admin en modo coach' },
  'src/pages/CoachNotifications.jsx': { route: '/coach/notifications', profile: 'Coach (licencia) · Super Admin en modo coach' },
  'src/pages/ClientProfile.jsx': { route: '/coach/client/:id', profile: 'Coach (licencia) · Super Admin en modo coach' },
  'src/pages/ClientDashboard.jsx': { route: '/client', profile: 'Atleta (plan) · coach/Super Admin en modo atleta' },
  'src/pages/ClientOnboarding.jsx': { route: '/client/onboarding', profile: 'Atleta (alta inicial)' },
  'src/pages/ElArquitecto.jsx': { route: '/client/arquitecto', profile: 'Atleta (app architect)' },
  'src/pages/AppTrainerPro.jsx': { route: '/client/entrenamiento', profile: 'Atleta (app trainerPro)' },
  'src/pages/MonitoreoDisciplina.jsx': { route: '/client/disciplina', profile: 'Atleta (app discipline)' },
  'src/pages/WomensPerformance.jsx': { route: '/client/womens-performance', profile: 'Atleta (app hormonal; solo ATHLETE)' },
  'src/pages/Chat.jsx': { route: '/chat', profile: 'Autenticados (Super Admin, coach, atleta)' },
  'src/App.jsx': { route: '(global)', profile: 'Todos' },
};
const JSX_FILES = walk(resolve(REPO, 'src'), ['.jsx']).filter((f) => !f.includes(`${join('src', 'i18n')}`));
const importers = new Map();
for (const file of JSX_FILES) {
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(/import\s+[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    let target = resolve(dirname(file), m[1]);
    if (!/\.\w+$/.test(target)) target = [`${target}.jsx`, `${target}.js`, join(target, 'index.jsx')].find(existsSync) ?? target;
    const list = importers.get(rel(target)) ?? new Set();
    list.add(rel(file));
    importers.set(rel(target), list);
  }
}
function pagesOf(file, seen = new Set()) {
  if (ROUTES[file]) return [file];
  if (seen.has(file)) return [];
  seen.add(file);
  return [...(importers.get(file) ?? [])].flatMap((parent) => pagesOf(parent, seen));
}

// ------------------------------------------------------------------ pruebas que nombran cada control
const TEST_FILES = [
  ...walk(resolve(REPO, 'tools/review'), ['.mjs']), ...walk(resolve(REPO, 'tools/local-lab'), ['.mjs']),
  ...walk(resolve(REPO, 'scripts'), ['.mjs']).filter((f) => basename(f).startsWith('verify-')), ...walk(resolve(REPO, 'tests'), ['.mjs']),
].filter((f) => !f.includes('controls-inventory'));
const TESTS = TEST_FILES.map((file) => {
  const source = readFileSync(file, 'utf8');
  const kind = /chromium|playwright/.test(source) ? 'e2e navegador' : rel(file).startsWith('tests/') ? 'unitaria' : 'verificador estático';
  return { file: rel(file), source, kind };
});
function evidenceFor(control) {
  const hits = [];
  for (const t of TESTS) {
    const byId = control.testId && (t.source.includes(`'${control.testId}'`) || t.source.includes(`"${control.testId}"`));
    const byText = control.textEs.length >= 6 && !/[{}]/.test(control.textEs)
      && [`'${control.textEs}'`, `"${control.textEs}"`, `name: '${control.textEs}'`, `name:'${control.textEs}'`].some((needle) => t.source.includes(needle));
    if (byId || byText) hits.push(`${t.kind}: ${t.file}`);
  }
  return [...new Set(hits)];
}

// ------------------------------------------------------------------ controles en JSX
const CONTROL_TAGS = new Set(['button', 'a', 'Link', 'NavLink', 'select', 'summary', 'form']);
const INPUT_ACTION_TYPES = new Set(['checkbox', 'radio', 'submit', 'file', 'range', 'reset', 'image']);
const ACTION_ATTRS = ['onClick', 'onChange', 'onSubmit', 'onKeyDown', 'onPointerDown'];
const ROLE_CONTROLS = new Set(['button', 'tab', 'switch', 'menuitem', 'link', 'checkbox', 'radio', 'option']);

function attr(node, name) { return node.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name); }
function attrText(node, name, source) {
  const a = attr(node, name);
  if (!a) return null;
  if (!a.value) return 'true';
  if (a.value.type === 'StringLiteral') return a.value.value;
  return source.slice(a.value.start, a.value.end);
}
const COPY_PAIRS = new Map();
function stringsOf(expr, source) {
  if (!expr) return [];
  switch (expr.type) {
    case 'StringLiteral': return [expr.value];
    case 'TemplateLiteral': return expr.expressions.length ? [`{${squash(source.slice(expr.start, expr.end), 60)}}`] : [expr.quasis[0].value.cooked];
    case 'CallExpression': {
      const callee = source.slice(expr.callee.start, expr.callee.end);
      // copy('ES', 'EN'): texto bilingüe en línea.
      if (/^(copy|tr|pick)$/.test(callee) && expr.arguments.length >= 2 && expr.arguments.every((a) => a.type === 'StringLiteral')) {
        COPY_PAIRS.set(expr.arguments[0].value.replace(/\s+/g, ' ').trim(), expr.arguments[1].value);
        return [expr.arguments[0].value];
      }
      if (/uiText|labelFor|text$/i.test(callee) && expr.arguments[0]) return stringsOf(expr.arguments[0], source);
      return [`{${squash(source.slice(expr.start, expr.end), 60)}}`];
    }
    case 'ConditionalExpression': {
      const both = [stringsOf(expr.consequent, source), stringsOf(expr.alternate, source)].filter((list) => list.length);
      return both.length === 2 ? [{ alt: both }] : both.flat();
    }
    case 'LogicalExpression': return stringsOf(expr.right, source);
    case 'JSXElement': case 'JSXFragment': return textParts(expr, source);
    case 'Identifier': case 'MemberExpression': return [`{${squash(source.slice(expr.start, expr.end), 50)}}`];
    default: return [];
  }
}
// Fragmentos de texto de un elemento (cada uno es una clave de traducción o un valor dinámico); { alt: [[…], […]] } = alternativa.
function textParts(node, source) {
  const parts = [];
  for (const child of node.children ?? []) {
    if (child.type === 'JSXText') { const t = child.value.replace(/\s+/g, ' ').trim(); if (t) parts.push(t); }
    else if (child.type === 'JSXExpressionContainer') parts.push(...stringsOf(child.expression, source));
    else if (child.type === 'JSXElement' || child.type === 'JSXFragment') {
      const name = child.openingElement?.name?.name ?? '';
      if (/^[A-Z]/.test(name) && !(child.children ?? []).length) continue; // icono
      parts.push(...textParts(child, source));
    }
  }
  return parts.filter((part) => typeof part !== 'string' || part.trim());
}
const render = (parts, map) => parts.map((part) => (typeof part === 'string' ? map(part) : part.alt.map((list) => render(list, map)).join(' | '))).join(' ').replace(/\s+/g, ' ').trim();
const textOf = (node, source) => render(textParts(node, source), (part) => part);
const DICTIONARY = /^\{(t|text|labels|copy|security)\b[.(]|^\{t\(|^\{text\./;
function englishPart(part) {
  const key = part.replace(/\s+/g, ' ').trim();
  if (!key || key.startsWith('{')) return DICTIONARY.test(key) ? `${key}*` : key;
  return EN_INTERFACE[part] ?? EN_INTERFACE[key] ?? COPY_PAIRS.get(key) ?? (/^[\s\d·:/.,()←→+-]*$/.test(key) ? key : `(sin EN: ${key})`);
}
const englishOf = (parts) => render(parts, englishPart);
// Texto del control: el propio; si es un formulario, el de su botón de envío.
function controlParts(node, tag, source) {
  if (tag !== 'form') return textParts(node, source);
  let submit = null;
  const visit = (n) => {
    for (const child of n.children ?? []) {
      if (submit) return;
      if (child.type === 'JSXElement') {
        const name = child.openingElement.name.name;
        const type = child.openingElement.attributes.find((a) => a.name?.name === 'type')?.value?.value;
        if (name === 'button' && (type === 'submit' || !type)) { submit = child; return; }
        visit(child);
      } else if (child.type === 'JSXExpressionContainer' && child.expression?.type === 'LogicalExpression' && child.expression.right?.type === 'JSXElement') visit({ children: [child.expression.right] });
    }
  };
  visit(node);
  return submit ? textParts(submit, source) : [];
}

function conditionsOf(path, source) {
  const out = [];
  let child = path;
  for (let p = path.parentPath; p && out.length < 4; child = p, p = p.parentPath) {
    if (p.isFunction() && /^[A-Z]/.test(componentNameOf(p) ?? '')) break;
    if (p.isLogicalExpression() && p.node.operator === '&&' && child.node === p.node.right) out.push(source.slice(p.node.left.start, p.node.left.end));
    else if (p.isConditionalExpression() && child.node !== p.node.test) {
      const test = source.slice(p.node.test.start, p.node.test.end);
      out.push(child.node === p.node.consequent ? test : `!(${test})`);
    }
  }
  return out.reverse().map((c) => squash(c, 90));
}
function componentNameOf(fnPath) {
  if (fnPath.node.id?.name) return fnPath.node.id.name;
  const parent = fnPath.parentPath;
  if (parent?.isVariableDeclarator()) return parent.node.id.name;
  if (parent?.isCallExpression() && parent.parentPath?.isVariableDeclarator()) return parent.parentPath.node.id.name;
  if (parent?.isExportDefaultDeclaration()) return 'default';
  return null;
}
function enclosingComponent(path) {
  for (let p = path.parentPath; p; p = p.parentPath) {
    if (p.isFunction()) { const name = componentNameOf(p); if (name && /^[A-Z]/.test(name)) return { name, path: p }; }
  }
  return { name: '(módulo)', path: null };
}

function localFunctions(ast, source) {
  const map = new Map();
  traverse(ast, {
    enter(path) {
      const node = path.node;
      if (path.isFunctionDeclaration() && node.id) map.set(node.id.name, source.slice(node.start, node.end));
      else if (path.isVariableDeclarator() && node.id.type === 'Identifier' && node.init) {
        const init = node.init.type === 'CallExpression' && /useCallback|useMemo/.test(source.slice(node.init.callee.start, node.init.callee.end)) ? node.init.arguments[0] : node.init;
        if (init && /Function|Arrow/.test(init.type)) map.set(node.id.name, source.slice(init.start, init.end));
      }
    },
  });
  return map;
}
function expandHandler(code, locals, depth = 0, seen = new Set()) {
  let full = code;
  if (depth > 3) return full;
  for (const m of code.matchAll(/\b([a-zA-Z_]\w*)\s*(?:\(|$)/g)) {
    const name = m[1];
    if (seen.has(name) || !locals.has(name)) continue;
    seen.add(name);
    full += `\n${expandHandler(locals.get(name), locals, depth + 1, seen)}`;
  }
  // Manejador por referencia: onClick={prepareProposal}
  const bare = code.trim().match(/^\{?\s*([a-zA-Z_]\w*)\s*\}?$/);
  if (bare && locals.has(bare[1]) && !seen.has(bare[1])) { seen.add(bare[1]); full += `\n${expandHandler(locals.get(bare[1]), locals, depth + 1, seen)}`; }
  return full;
}
// Efectos de servicios: una llamada directa cuenta solo si ese nombre se importa de src/services o src/utils en el archivo; una
// llamada a método (service.saveDraft) cuenta si el nombre es propio de un servicio (no genérico como load o refresh).
const GENERIC = new Set(['load', 'reload', 'refresh', 'read', 'save', 'run', 'update', 'remove', 'select', 'insert', 'then', 'catch', 'map', 'filter', 'find', 'get', 'set', 'action', 'submit', 'open', 'close', 'toggle', 'fetch', 'list']);
function effectsWithServices(code, imported) {
  const e = effectsOf(code);
  for (const m of code.matchAll(/(\.)?\b([a-zA-Z_]\w+)\s*\(/g)) {
    const name = m[2];
    const svc = serviceEffects.get(name);
    if (!svc || GENERIC.has(name)) continue;
    if (m[1] ? name.length < 6 : !imported.has(name)) continue;
    for (const key of Object.keys(e)) for (const v of svc[key]) e[key].add(v);
  }
  return e;
}
function importedFromServices(source) {
  const names = new Set();
  for (const m of source.matchAll(/import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s+['"][^'"]*\/(?:services|utils)\/[^'"]+['"]/g)) {
    if (m[1]) names.add(m[1]);
    for (const part of (m[2] ?? '').split(',')) { const local = part.trim().split(/\s+as\s+/).pop(); if (local) names.add(local); }
  }
  return names;
}

const controls = [];
for (const file of JSX_FILES) {
  const source = readFileSync(file, 'utf8');
  let ast;
  try { ast = parseFile(source); } catch (error) { console.error(`no se pudo analizar ${rel(file)}: ${error.message}`); continue; }
  const locals = localFunctions(ast, source);
  const imported = importedFromServices(source);
  const fileRel = rel(file);
  const pages = [...new Set(pagesOf(fileRel))];
  traverse(ast, {
    JSXElement(path) {
      const node = path.node;
      const nameNode = node.openingElement.name;
      const tag = nameNode.type === 'JSXIdentifier' ? nameNode.name : source.slice(nameNode.start, nameNode.end);
      const type = attrText(node, 'type', source);
      const role = attrText(node, 'role', source);
      const handlers = ACTION_ATTRS.filter((a) => attr(node, a));
      let kind = null;
      const as = attrText(node, 'as', source);
      if (as === 'button' || as === 'a') kind = `${tag} as ${as}`;
      else if (CONTROL_TAGS.has(tag)) kind = tag === 'a' && !attr(node, 'href') && !handlers.length ? null : tag;
      else if (tag === 'input' && INPUT_ACTION_TYPES.has(type)) kind = `input[${type}]`;
      else if (role && ROLE_CONTROLS.has(role)) kind = `${tag}[role=${role}]`;
      else if (/^[a-z]/.test(tag) && handlers.some((h) => h === 'onClick' || h === 'onKeyDown')) kind = `${tag}(clicable)`;
      else if (/^[A-Z]/.test(tag) && attr(node, 'onClick') && !/Field|Input|Label/.test(tag)) kind = `${tag}(componente clicable)`;
      if (!kind) return;
      if (tag === 'form' && !attr(node, 'onSubmit')) return;
      if (tag === 'select' && !attr(node, 'onChange')) return;
      const component = enclosingComponent(path);
      const handlerCode = handlers.map((h) => `${h}=${attrText(node, h, source)}`).join(' ');
      const expanded = expandHandler(handlers.map((h) => attrText(node, h, source)).join('\n'), locals);
      const e = effectsWithServices(expanded, imported);
      const to = attrText(node, 'to', source) ?? attrText(node, 'href', source);
      if (to) e.nav.add(squash(to, 80));
      for (const m of expanded.matchAll(/setActiveTab\(\s*['"`]([A-Z_]+)['"`]/g)) e.nav.add(`pestaña ${m[1]}`);
      for (const m of expanded.matchAll(/\bon([A-Z]\w+)\s*\(/g)) if (!['Click', 'Change', 'Submit'].includes(m[1])) e.nav.add(`callback on${m[1]}`);
      const parts = controlParts(node, tag, source);
      const ownText = render(parts, (part) => part);
      const literalOf = (value) => value?.replace(/^\{?(?:uiText|copy)\(\s*['"`](.+?)['"`][\s\S]*$/, '$1');
      const textEs = squash(ownText || literalOf(attrText(node, 'aria-label', source)) || literalOf(attrText(node, 'title', source)) || (tag === 'select' ? '(selector)' : tag === 'form' ? '(envío del formulario)' : ''), 140);
      const textEn = ownText ? squash(englishOf(parts), 140) : '';
      const ariaLabel = attrText(node, 'aria-label', source);
      const insideLabel = Boolean(path.findParent((p) => p.isJSXElement() && p.node.openingElement.name.name === 'label'));
      let childAlt = false;
      path.traverse({ JSXElement(inner) { if (inner.node.openingElement.name.name === 'img' && attr(inner.node, 'alt')) childAlt = true; } });
      const ownAlt = tag === 'img' && Boolean(attr(node, 'alt'));
      const hasName = Boolean(textEs) || Boolean(ariaLabel) || Boolean(attr(node, 'aria-labelledby')) || Boolean(attrText(node, 'title', source)) || insideLabel || childAlt || ownAlt
        || tag === 'form' || tag === 'select' && insideLabel;
      // Elemento no interactivo con onClick y sin rol ni tabIndex: no se alcanza con teclado.
      const keyboard = !/^[a-z]+\(clicable\)$/.test(kind) || (Boolean(attr(node, 'role')) && Boolean(attr(node, 'tabIndex')));
      const backdrop = /stopPropagation|onClose\(\)|Escape/.test(handlerCode) && !attr(node, 'onClick');
      const confirm = /window\.confirm|\bconfirm\(|setConfirming\(true\)|setConfirm\w*\(true|Confirmar/.test(expanded) ? 'sí' : 'no';
      const errorHandling = /setError|setNotice\(\s*\{?\s*(?:tone|type)?:?\s*['"`]error|alert\(|toast|catch\s*\(|\.error\b/.test(expanded) ? 'sí' : 'no';
      const testId = attrText(node, 'data-testid', source);
      controls.push({
        file: fileRel, line: node.loc.start.line, component: component.name, kind,
        pages: pages.map((p) => ROUTES[p].route).join(' · ') || '(sin ruta: no montado)',
        profile: [...new Set(pages.map((p) => ROUTES[p].profile))].join(' · ') || '(no alcanzable)',
        textEs, textEn, testId,
        visibility: conditionsOf(path, source).join(' && ') || 'siempre (dentro de su componente)',
        disabled: squash(attrText(node, 'disabled', source) ?? '', 80),
        handler: squash(handlerCode || (to ? `navegación a ${to}` : tag === 'summary' ? 'abre/cierra el detalle' : ''), 160),
        destination: [...e.nav].join(' · '),
        rpcs: [...e.rpcs], reads: [...e.reads], writes: [...e.writes], edge: [...e.edge], storage: [...e.storage],
        confirm, errorHandling, hasName, keyboard: keyboard || backdrop,
      });
    },
  });
}

// ------------------------------------------------------------------ permisos, duplicidad, evidencia y decisión
const destinationKey = (c) => [...c.rpcs.filter((r) => !r.endsWith(':READ')), ...c.writes, ...c.edge, ...c.storage].sort().join('|');
const byDestination = new Map();
for (const c of controls) {
  const key = destinationKey(c);
  if (!key) continue;
  const list = byDestination.get(key) ?? [];
  list.push(c);
  byDestination.set(key, list);
}
for (const c of controls) {
  c.permission = [...c.rpcs.map((r) => `${r}: ${rpcPermission(r.split(':')[0])}`), ...c.writes.map((w) => `${w}: ${tablePermission(w.split(':')[0])}`),
    ...c.reads.map((r) => `${r} (lee): ${tablePermission(r)}`), ...c.edge.map((f) => `Edge Function ${f}: verifica JWT en la función`),
    ...c.storage.map((s) => `Storage ${s.split(':')[0]}: políticas de storage.objects`)].join(' ; ') || (c.destination ? 'navegación: la ruta destino aplica ProtectedRoute' : 'estado local de la interfaz (sin servidor)');
  const same = (byDestination.get(destinationKey(c)) ?? []).filter((o) => o !== c);
  c.duplicates = same.length ? `${same.length} control(es) con la misma acción: ${squash(same.slice(0, 3).map((o) => `${o.file.replace('src/', '')}:${o.line} «${o.textEs}»`).join(' ; '), 220)}` : '';
  c.evidence = evidenceFor(c);
  const manual = decisionFor(c);
  c.states = manual?.states ?? '';
  // Las comprobaciones automáticas mandan: un control sin nombre o sin teclado queda pendiente aunque tenga decisión manual.
  if (!c.hasName) { c.decision = 'CORREGIR (pendiente)'; c.justification = 'Sin nombre accesible (solo icono, sin aria-label/title ni etiqueta).'; c.reviewed = 'automática'; }
  else if (!c.keyboard) { c.decision = 'CORREGIR (pendiente)'; c.justification = 'Elemento no interactivo con onClick: sin rol ni tabIndex, no se alcanza con teclado.'; c.reviewed = 'automática'; }
  else if (manual) { c.decision = manual.decision === 'CORREGIR' ? 'CORREGIR (hecho)' : manual.decision; c.justification = manual.why; c.reviewed = 'manual'; }
  else { c.decision = 'CONSERVAR'; c.justification = 'Por defecto: no se demostró defecto ni duplicidad funcional; no revisado individualmente en esta auditoría.'; c.reviewed = 'por defecto'; }
  c.executed = c.evidence.some((e) => e.startsWith('e2e')) ? 'cubierto por arnés e2e' : c.evidence.length ? 'nombrado en verificador/unitaria (no en navegador)' : 'no ejecutado: sin prueba que lo nombre (revisado en código)';
}
controls.sort((a, b) => a.profile.localeCompare(b.profile) || a.file.localeCompare(b.file) || a.line - b.line);

// ------------------------------------------------------------------ salida
const COLUMNS = [
  ['perfil', (c) => c.profile], ['ruta', (c) => c.pages], ['ubicación', (c) => `${c.file}:${c.line} (${c.component})`], ['tipo', (c) => c.kind],
  ['texto ES', (c) => c.textEs], ['texto EN', (c) => c.textEn], ['data-testid', (c) => c.testId ?? ''],
  ['visibilidad', (c) => c.visibility + (c.disabled ? ` · deshabilitado si ${c.disabled}` : '')], ['acción/manejador', (c) => c.handler],
  ['destino/RPC', (c) => [c.destination, ...c.rpcs, ...c.edge.map((f) => `edge:${f}`)].filter(Boolean).join(' · ')],
  ['datos lee', (c) => c.reads.join(' · ')], ['datos modifica', (c) => [...c.writes, ...c.storage.map((s) => `storage:${s}`), ...c.rpcs.filter((r) => !/:READ$/.test(r))].join(' · ')],
  ['permiso servidor', (c) => c.permission], ['estados entrada/salida', (c) => c.states], ['confirmación', (c) => c.confirm], ['error', (c) => c.errorHandling],
  ['duplicidad', (c) => c.duplicates], ['evidencia', (c) => [c.executed, ...c.evidence].join(' ; ')], ['decisión', (c) => c.decision],
  ['justificación', (c) => `${c.justification} [${c.reviewed}]`],
];
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
mkdirSync(OUT, { recursive: true });
const csv = [COLUMNS.map(([h]) => csvCell(h)).join(','), ...controls.map((c) => COLUMNS.map(([, f]) => csvCell(f(c))).join(','))].join('\n');
writeFileSync(join(OUT, 'controls-inventory-2026-12-04.csv'), `${csv}\n`);

const count = (pred) => controls.filter(pred).length;
const byProfile = [...new Set(controls.map((c) => c.profile))].map((p) => [p, count((c) => c.profile === p)]);
const byDecision = [...new Set(controls.map((c) => c.decision))].map((d) => [d, count((c) => c.decision === d)]);
const md = [
  '# Inventario de controles · 2026-12-04',
  '',
  `Generado por \`node tools/audit/controls-inventory.mjs\` a partir del código de \`${process.env.GENESIS_INVENTORY_REF ?? 'esta rama'}\`. La matriz completa (todas las columnas) está en [controls-inventory-2026-12-04.csv](controls-inventory-2026-12-04.csv).`,
  `Permisos leídos del catálogo de revisión (${catalog ? `solo lectura, ${catalog.at}` : 'no leído'}).`,
  '',
  `- Controles: **${controls.length}** en ${new Set(controls.map((c) => c.file)).size} archivos.`,
  `- Nombrados en un arnés e2e de navegador (por data-testid o texto exacto; la corrida concreta está en la evidencia): ${count((c) => c.executed === 'cubierto por arnés e2e')}; nombrados solo en verificadores/unitarias: ${count((c) => c.executed.startsWith('nombrado'))}; sin prueba que los nombre: ${count((c) => c.executed.startsWith('no ejecutado'))}.`,
  `- Decisión manual: ${count((c) => c.reviewed === 'manual')}; automática (nombre accesible): ${count((c) => c.reviewed === 'automática')}; por defecto: ${count((c) => c.reviewed === 'por defecto')}.`,
  '',
  '| Perfil | Controles |', '|---|---:|', ...byProfile.map(([p, n]) => `| ${p} | ${n} |`), '',
  '| Decisión | Controles |', '|---|---:|', ...byDecision.map(([d, n]) => `| ${d} | ${n} |`), '',
  '## Controles con decisión manual o hallazgo', '',
  '| Ubicación | Texto ES | Destino/RPC | Confirmación | Evidencia | Decisión | Justificación |', '|---|---|---|---|---|---|---|',
  ...controls.filter((c) => c.reviewed !== 'por defecto').map((c) => `| ${c.file.replace('src/', '')}:${c.line} | ${c.textEs.replace(/\|/g, '/')} | ${[c.destination, ...c.rpcs].filter(Boolean).join(' · ').replace(/\|/g, '/')} | ${c.confirm} | ${c.executed} | ${c.decision} | ${c.justification.replace(/\|/g, '/')} |`),
  '',
  '## Controles no ejecutados en navegador, por pantalla', '',
  'Motivo común: ningún arnés los nombra (por data-testid o texto exacto). Se revisaron en código (manejador, destino, permiso del servidor) y no se demostró defecto; los de texto dinámico pueden estar cubiertos sin que el emparejamiento por texto lo detecte.', '',
  '| Archivo | Sin prueba que lo nombre | Total |', '|---|---:|---:|',
  ...[...new Set(controls.map((c) => c.file))].map((file) => [file, count((c) => c.file === file && c.executed.startsWith('no ejecutado')), count((c) => c.file === file)])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([file, n, total]) => `| ${file} | ${n} | ${total} |`),
  '',
  '## Límites del inventario', '',
  '- Detecta controles en JSX (button, a/Link con destino, select con onChange, input de acción, form con onSubmit, summary, roles de control y elementos con onClick). Los textos dinámicos aparecen como `{expresión}`; un `*` en EN indica diccionario propio del componente.',
  '- Destino/RPC se resuelve siguiendo el manejador por funciones locales y servicios importados (hasta 3 niveles); una RPC con `p_action` variable aparece sin acción y se listan todas las RPC alcanzables desde el manejador, también las de ramas que esa acción no toma (p. ej. «Solicitar» comparte manejador con «Aprobar», que prepara la propuesta).',
  '- «Permiso servidor» es el catálogo real de revisión (SECURITY DEFINER, auth.uid(), rechazo 42501, ejecución anónima; políticas RLS por tabla). No sustituye a las suites SQL de permisos.',
  '- Decisión «por defecto» = no se demostró defecto ni duplicidad; no equivale a «probado».',
  '',
].join('\n');
writeFileSync(join(OUT, 'controls-inventory-2026-12-04.md'), md);
console.log(`controles=${controls.length} manual=${count((c) => c.reviewed === 'manual')} sin-nombre=${count((c) => !c.hasName)} e2e=${count((c) => c.executed === 'cubierto por arnés e2e')} catálogo=${catalog ? 'sí' : 'no'}`);
