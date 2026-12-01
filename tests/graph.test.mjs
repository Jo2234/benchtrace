import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { initSync } from '@relate/relate-wasm';
import { action, openGraph } from '../src/graph.js';
import { sample } from '../src/fixture.js';

initSync({ module: await readFile(new URL('../node_modules/@relate/relate-wasm/relate_bg.wasm', import.meta.url)) });

function withGraph(t, data = sample) {
  const graph = openGraph(data);
  t.after(() => graph.close());
  return graph;
}

test('Relate traverses scanned bin, kit-mediated repair, and direct repair without mixing lots', t => {
  const [bin, kitRepair, directRepair, review] = withGraph(t).trace('CBL-042');
  assert.deepEqual([bin.id, kitRepair.id, directRepair.id, review.id], ['B-07', 'R-204', 'R-221', 'R-236']);
  assert.deepEqual(kitRepair.paths[0].steps.map(n => n.id), ['CBL-042', 'KIT-14', 'R-204']);
  assert.equal(kitRepair.paths[0].records[1].record, 'WO-204 · Mechanic logged kit KIT-14');
  assert.equal(action(bin), 'Isolate stock');
  assert.equal(action(directRepair), 'Review work order');
});

test('a verified downstream mechanic scan does not clear an upstream unverified record', t => {
  const entry = withGraph(t).trace('CBL-042').find(n => n.id === 'R-236');
  assert.equal(entry.confirmed, false);
  assert.deepEqual(entry.paths[0].records.map(r => r.state), ['unverified', 'confirmed']);
  assert.equal(action(entry), 'Verify record');
});

test('a confirmed parallel path wins while both evidence paths remain inspectable', t => {
  const input = structuredClone(sample);
  input.links.push({ from: 'CBL-042', to: 'R-236', kind: 'fitted', state: 'confirmed', record: 'WO-236 · Second scan' });
  const entries = withGraph(t, input).trace('CBL-042');
  assert.equal(entries.filter(n => n.id === 'R-236').length, 1);
  const entry = entries.find(n => n.id === 'R-236');
  assert.equal(entry.confirmed, true);
  assert.deepEqual(entry.paths.map(p => p.confirmed), [true, false]);
});

test('second lot and empty lot have their own trace results', t => {
  const graph = withGraph(t);
  assert.deepEqual(graph.trace('CBL-059').map(n => n.id), ['B-19', 'R-247']);
  assert.deepEqual(graph.trace('PAD-117'), []);
  assert.throws(() => graph.trace('NONE'), /Unknown lot/);
});

test('invalid edge endpoints and duplicate node IDs are rejected', () => {
  const invalid = structuredClone(sample);
  invalid.links[0].to = 'KIT-14';
  assert.throws(() => openGraph(invalid), /Invalid stocked link/);
  invalid.nodes.push(invalid.nodes[0]);
  assert.throws(() => openGraph(invalid), /duplicate node ID/);
});

test('an all-lots dataset with no links works', t => {
  const graph = withGraph(t, { name: 'New inventory', nodes: [sample.nodes[0]], links: [] });
  assert.deepEqual(graph.trace('CBL-042'), []);
});
