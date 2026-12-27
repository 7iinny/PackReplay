import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { demos } from '../src/bridge/demo.ts'
import { sampleWork, saveWork } from '../src/workspace.ts'

const commands = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']
const python = commands.find(
  (command) =>
    spawnSync(command, ['-c', 'import sys; sys.exit(sys.version_info < (3, 8))']).status === 0,
)

// Execute the bundled notebook only. Its input is inert JSON, including the custom-file exercise.
const runner = String.raw`
import io, json, math, sys
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

samples = json.load(sys.stdin)
base = Path(".") if Path("check_replay.py").is_file() else Path("examples")
book = json.loads((base / "PackReplay.ipynb").read_text(encoding="utf-8"))
assert (book["nbformat"], book["nbformat_minor"]) == (4, 5)
assert len({c["id"] for c in book["cells"]}) == len(book["cells"])
read_text = Path.read_text

def local_or_generated(path, *args, **kwargs):
    if path.name == "custom.json" or (not path.is_file() and path.name in samples):
        return samples[path.name]
    return read_text(path, *args, **kwargs)

codes = [cell for cell in book["cells"] if cell["cell_type"] == "code"]
scope = {}
with patch.object(Path, "read_text", local_or_generated):
    for i, cell in enumerate(codes, 1):
        source = "".join(cell["source"])
        output = io.StringIO()
        with redirect_stdout(output):
            exec(compile(source, cell["id"], "exec"), scope)
        assert cell["execution_count"] == i, cell["id"]
        saved = "".join("".join(out["text"]) for out in cell["outputs"])
        assert saved == output.getvalue(), (cell["id"], saved, output.getvalue())
    assert scope["before"]["firstLimit"]["group"] == 16
    assert scope["after"]["firstLimit"] is None
    assert scope["count"] == 437
    assert math.isclose(scope["usable"](scope["a"]) - scope["usable"](scope["b"]), 4.32)
    custom = "".join(codes[-1]["source"]).replace("my_file = None", 'my_file = "custom.json"')
    exec(compile(custom, "user-file", "exec"), scope)
    assert len(scope["mine"]["hours"]) == 24
    assert scope["mine"]["window"]["voltageV"] == 720
    print(f"verified {len(codes)} code cells")
`

test(
  '标准库逐格运行笔记本，核对保存的输出和自选回放入口',
  { skip: python ? false : '需要 Python 3.8 或以上版本' },
  () => {
    const samples = {
      'studio.json': saveWork(sampleWork(demos[0])),
      'studio-replanned.json': saveWork(sampleWork(demos[0], true)),
      'custom.json': saveWork(sampleWork(demos.find((d) => d.id === 'campus')!)),
    }
    for (const cwd of ['../', '../examples/']) {
      const run = spawnSync(python!, ['-B', '-X', 'utf8', '-c', runner], {
        cwd: fileURLToPath(new URL(cwd, import.meta.url)),
        input: JSON.stringify(samples),
        encoding: 'utf8',
        timeout: 15000,
      })
      assert.equal(run.status, 0, run.stderr)
      assert.match(run.stdout, /verified 7 code cells/)
    }
  },
)
