import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/**
 * Loads the package, and compiles against it, the way a project does that installed it. Run after `pnpm build`.
 *
 * The packed files go to a temporary folder with a package.json of its own. Inside a checkout the
 * package can import itself by name, and the check would load whatever dist/ lies there.
 */

const ADAPTERS = {
  KnexConditionAdapter: 'knex',
  KyselyConditionAdapter: 'kysely',
  MikroOrmConditionAdapter: '@mikro-orm/core',
}

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const { name: NAME, version, peerDependencies, peerDependenciesMeta } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
/** Also a driver that no adapter loads, such as mysql2. */
const PEERS = Object.keys(peerDependencies)

/** The names that a TypeScript project sees as values, found through `exports.types` of the installed package. */
function declaredValues(folder) {
  const entry = join(folder, 'consumer.mts')
  writeFileSync(entry, `export * from '${NAME}'`)
  const program = ts.createProgram([entry], { module: ts.ModuleKind.NodeNext, types: [] })
  const checker = program.getTypeChecker()
  const hasValue = (symbol) => {
    if (symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)) return false
    if (symbol.flags & ts.SymbolFlags.Alias) return hasValue(checker.getImmediateAliasedSymbol(symbol))
    return Boolean(symbol.flags & ts.SymbolFlags.Value)
  }
  const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(entry)))
  return symbols.filter(hasValue).map((symbol) => symbol.name)
}

/** The errors of an app that is itself an ES module and takes the package with `nodenext`. */
function compileErrors(folder) {
  const app = join(folder, 'app.mts')
  writeFileSync(
    app,
    `import { ConditionBuilder, KyselyConditionAdapter, type Condition } from '${NAME}'
const condition: Condition = ConditionBuilder.create<{ id: number }>().where('id').eq(1).build()
new KyselyConditionAdapter({ dialect: 'postgres' }).serialize(condition)`
  )
  // skipLibCheck: the declarations name the types of every peer, also of the one that is missing
  const program = ts.createProgram([app], { module: ts.ModuleKind.NodeNext, strict: true, skipLibCheck: true, types: [] })
  return ts.getPreEmitDiagnostics(program).map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '))
}

function install(folder, peers) {
  mkdirSync(join(folder, 'node_modules', NAME), { recursive: true })
  cpSync(join(temp, 'package'), join(folder, 'node_modules', NAME), { recursive: true })
  for (const peer of peers) {
    mkdirSync(dirname(join(folder, 'node_modules', peer)), { recursive: true })
    symlinkSync(realpathSync(join(root, 'node_modules', peer)), join(folder, 'node_modules', peer), 'dir')
  }
  writeFileSync(join(folder, 'package.json'), '{ "private": true }')
}

const consumer = (values) => `
import { createRequire } from 'node:module'
import * as all from '${NAME}'
import { ${values.join(', ')} } from '${NAME}'

const named = { ${values.join(', ')} }
const require = createRequire(import.meta.url)
const required = require('${NAME}')
const file = require.resolve('${NAME}')
const construct = (name) => {
  try {
    new required[name]({ dialect: 'postgres' })
    return null
  } catch (error) {
    return String(error)
  }
}
const names = Object.keys(required)
console.log(JSON.stringify({
  file,
  imported: Object.keys(all).filter((name) => !['default', '__esModule', 'module.exports'].includes(name)),
  required: names,
  values: names.filter((name) => required[name] !== undefined),
  different: Object.keys(named).filter((name) => named[name] !== required[name]),
  errors: Object.fromEntries(${JSON.stringify(Object.keys(ADAPTERS))}.map((name) => [name, construct(name)])),
}))
`

function load(folder, values) {
  writeFileSync(join(folder, 'consumer.mjs'), consumer(values))
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(folder, 'consumer.mjs')], { cwd: folder, encoding: 'utf8' })
  return status === 0 ? JSON.parse(stdout) : { failure: stderr.match(/^\w*Error.*$/m)?.[0] ?? stderr }
}

function problemsOf(folder, missing, values, result) {
  if (result.failure) return [`does not load: ${result.failure}`]
  const without = (names, others) => names.filter((name) => !others.includes(name)).join(', ')
  const findings = {
    'an ES module app does not compile': compileErrors(folder).join('; '),
    'loaded another file': result.file.startsWith(join(folder, 'node_modules')) ? '' : result.file,
    'require() has it, import does not': without(result.required, result.imported),
    'import has it, require() does not': without(result.imported, result.required),
    'import and require() differ': result.different.join(', '),
    'in the types, not in the package': without(values, result.values),
    'in the package, not in the types': without(result.values, values),
  }
  for (const [adapter, peer] of Object.entries(ADAPTERS)) {
    const error = result.errors[adapter]
    const isRight = peer === missing ? error?.startsWith(`Error: ${adapter} requires the "${peer}" package`) : error === null
    if (!isRight) findings[`new ${adapter}()`] = error ?? 'no error, although the package is missing'
  }
  return Object.entries(findings).flatMap(([what, found]) => (found ? [`${what}: ${found}`] : []))
}

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'check-package-')))
let failed = false
try {
  const tarball = join(temp, 'package.tgz')
  execFileSync('pnpm', ['--dir', root, 'pack', '--out', tarball], { stdio: ['ignore', 'ignore', 'inherit'] })
  execFileSync('tar', ['-xzf', tarball, '-C', temp])
  if (!existsSync(join(temp, 'package/dist/index.js'))) throw new Error('the package has no dist/index.js: run `pnpm build` first')

  console.log(`${NAME}@${version}`)
  // `removeComments` in a tsconfig takes every comment out of the types, and no other check notices
  const registry = readFileSync(join(temp, 'package/dist/types/adapters/ConditionAdapterRegistry.d.ts'), 'utf8')
  failed = !/@deprecated[^/]*\*\/\s*static getInstance\(/.test(registry)
  console.log(`${failed ? 'FAILED' : 'ok'}: the types say that getInstance() is deprecated`)
  // Without the mark a package manager installs the peer in every service, or stops because it is missing
  const demanded = PEERS.filter((peer) => peerDependenciesMeta[peer]?.optional !== true)
  failed ||= demanded.length > 0
  console.log(demanded.length > 0 ? `FAILED: not marked as optional: ${demanded.join(', ')}` : `ok: every peer is optional: ${PEERS.join(', ')}`)
  for (const missing of ['nothing', ...PEERS]) {
    const folder = join(temp, 'without', missing)
    const installed = PEERS.filter((peer) => peer !== missing)
    install(folder, installed)
    const values = declaredValues(folder)
    const result = load(folder, values)
    const problems = problemsOf(folder, missing, values, result)
    const outcome = problems.length > 0 ? 'FAILED' : 'ok'
    console.log(`${outcome}: missing ${missing}, ${values.length} values in the types, loaded ${result.file ?? 'nothing'}`)
    for (const problem of problems) console.log(`  ${problem}`)
    failed ||= problems.length > 0
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
