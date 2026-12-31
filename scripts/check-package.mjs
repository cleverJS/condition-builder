import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/**
 * Loads the package the way a project does that installed it. Run after `pnpm build`.
 *
 * The packed files go to a temporary folder with a package.json of its own. Inside a checkout the
 * package can import itself by name, and the check would load whatever dist/ lies there.
 */

const ADAPTERS = {
  KnexConditionAdapter: 'knex',
  KyselyConditionAdapter: 'kysely',
  MikroOrmConditionAdapter: '@mikro-orm/core',
}
const PEERS = Object.values(ADAPTERS)

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const { name: NAME, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

function exportedValues() {
  const entry = join(root, 'src/index.ts')
  const { config } = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
  const program = ts.createProgram([entry], ts.parseJsonConfigFileContent(config, ts.sys, root).options)
  const checker = program.getTypeChecker()
  const hasValue = (symbol) => {
    if (symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)) return false
    if (symbol.flags & ts.SymbolFlags.Alias) return hasValue(checker.getImmediateAliasedSymbol(symbol))
    return Boolean(symbol.flags & ts.SymbolFlags.Value)
  }
  const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(entry)))
  return symbols.filter(hasValue).map((symbol) => symbol.name)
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
    return error.message
  }
}
const names = Object.keys(required)
console.log(JSON.stringify({
  file,
  isLoaded: require.cache[file]?.exports === required,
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
    'loaded another file': result.isLoaded && result.file.startsWith(join(folder, 'node_modules')) ? '' : result.file,
    'require() has it, import does not': without(result.required, result.imported),
    'import has it, require() does not': without(result.imported, result.required),
    'import and require() differ': result.different.join(', '),
    'in src/index.ts, not in the package': without(values, result.values),
    'in the package, not in src/index.ts': without(result.values, values),
  }
  for (const [adapter, peer] of Object.entries(ADAPTERS)) {
    const error = result.errors[adapter]
    const isRight = peer === missing ? error?.includes(`requires the "${peer}" package`) : error === null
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

  const values = exportedValues()
  console.log(`${NAME}@${version}: src/index.ts exports ${values.length} values`)
  for (const missing of ['nothing', ...PEERS]) {
    const folder = join(temp, 'without', missing)
    const installed = PEERS.filter((peer) => peer !== missing)
    install(folder, installed)
    const result = load(folder, values)
    const problems = problemsOf(folder, missing, values, result)
    console.log(`${problems.length > 0 ? 'FAILED' : 'ok'}: missing ${missing}, loaded ${result.file ?? 'nothing'}`)
    for (const problem of problems) console.log(`  ${problem}`)
    failed ||= problems.length > 0
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
