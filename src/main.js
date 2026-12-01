import init from '@relate/relate-wasm';
import wasm from '@relate/relate-wasm/relate_bg.wasm?url';
import { action, openGraph } from './graph.js';
import { sample } from './fixture.js';
import './style.css';

const $ = id => document.getElementById(id);
const lotSelect = $('lot');
const filters = $('filters');
let graph;
let entries = [];
let filter = 'all';
let selectedId;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function visibleEntries() {
  return entries.filter(entry => filter === 'all' || entry.confirmed === (filter === 'confirmed'));
}

function renderMetrics() {
  const confirmed = entries.filter(entry => entry.confirmed);
  const groups = [
    ['Confirmed stock bins', confirmed.filter(entry => entry.kind === 'bin').length, 'stock'],
    ['Confirmed repair tickets', confirmed.filter(entry => entry.kind === 'repair').length, 'repair'],
    ['Records to verify', entries.length - confirmed.length, 'review'],
  ];
  $('metrics').replaceChildren(...groups.map(([label, count, tone]) => {
    const box = element('div', `metric ${tone}`);
    box.append(element('span', 'metric-count', String(count)), element('span', 'metric-label', label));
    return box;
  }));
}

function showEvidence(entry, pathIndex = 0) {
  const area = $('evidence');
  area.replaceChildren();
  if (!entry) {
    $('evidence-subtitle').textContent = 'Select a linked record to inspect its source.';
    area.append(element('p', 'empty evidence-empty', 'No evidence path in this view.'));
    return;
  }
  $('evidence-subtitle').textContent = `${entry.id} · ${entry.title}`;
  if (entry.paths.length > 1) {
    const label = element('label', 'path-picker', 'Evidence path');
    const select = element('select');
    entry.paths.forEach((path, i) => {
      const label = `Path ${i + 1} · ${path.confirmed ? 'Confirmed' : 'Needs review'}`;
      select.add(new Option(label, String(i), false, i === pathIndex));
    });
    select.addEventListener('change', () => {
      showEvidence(entry, Number(select.value));
      area.querySelector('select')?.focus();
    });
    label.append(select);
    area.append(label);
  }

  const path = entry.paths[pathIndex];
  const flow = element('ol', 'flow');
  const labels = { lot: 'Supplier lot', kit: 'Parts kit', repair: 'Repair ticket', bin: 'Stock bin' };
  const relations = { STOCKED_IN: 'Stocked in', PACKED_IN: 'Packed in', FITTED_TO: 'Fitted to' };
  path.steps.forEach((step, index) => {
    const item = element('li', 'flow-step');
    const stepBox = element('div', 'step-box');
    stepBox.append(element('span', 'step-label', labels[step.kind]), element('strong', '', step.id),
      element('span', 'step-title', step.title));
    item.append(stepBox);
    const record = path.records[index];
    if (record) {
      const edge = element('div', `edge ${record.state}`);
      edge.append(element('strong', '', `${relations[record.kind]}${record.state === 'unverified' ? ' · Unverified' : ''}`),
        element('span', '', record.record));
      item.append(edge);
    }
    flow.append(item);
  });
  area.append(flow);
}

function renderResults({ focusRecord = false } = {}) {
  const outlets = visibleEntries();
  if (!outlets.some(entry => entry.id === selectedId))
    selectedId = (outlets.find(entry => entry.paths[0].steps.length > 2) ?? outlets[0])?.id;
  const list = $('results');
  list.replaceChildren();
  for (const entry of outlets) {
    const li = element('li');
    const button = element('button', 'result');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(entry.id === selectedId));
    const record = element('span', 'record-name');
    record.append(element('span', 'record-id', entry.id), element('strong', '', entry.title),
      element('small', '', entry.detail));
    const chip = element('span', `chip ${entry.confirmed ? 'confirmed' : 'review'}`, action(entry));
    button.append(record, chip, element('span', 'chevron', '›'));
    button.addEventListener('click', () => {
      selectedId = entry.id;
      renderResults({ focusRecord: true });
    });
    li.append(button);
    list.append(li);
  }
  if (!outlets.length) list.append(element('li', 'empty', entries.length ? 'No records match this filter.' : 'No downstream records for this lot.'));
  showEvidence(outlets.find(entry => entry.id === selectedId));
  if (focusRecord) list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

function setFilter(value) {
  filter = value;
  filters.querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  });
  renderResults();
}

function runTrace() {
  const lot = graph.lots.find(candidate => candidate.id === lotSelect.value);
  $('lot-note').textContent = lot.detail;
  entries = graph.trace(lot.id);
  selectedId = undefined;
  $('export').disabled = entries.length === 0;
  renderMetrics();
  setFilter('all');
}

function useDataset(data, isSample) {
  const next = openGraph(data);
  // Run the trace query before replacing an existing, working dataset.
  try {
    next.trace(next.lots[0].id);
  } catch (error) {
    next.close();
    throw error;
  }
  graph?.close();
  graph = next;
  $('dataset').textContent = isSample ? 'Synthetic workshop dataset' : graph.name;
  $('reset').hidden = isSample;
  lotSelect.replaceChildren(...graph.lots.map(lot => new Option(`${lot.id} · ${lot.title}`, lot.id)));
  runTrace();
}

function showMessage(text, isError = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', isError);
}

function csvCell(value) {
  let text = String(value);
  if (/^\s*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function downloadTrace() {
  const rows = [['Lot', 'Record', 'Kind', 'Title', 'Location', 'Action', 'Path state', 'Path', 'Source records']];
  for (const entry of entries) {
    for (const path of entry.paths) {
      rows.push([lotSelect.value, entry.id, entry.kind, entry.title, entry.detail, action(entry),
        path.confirmed ? 'confirmed' : 'unverified', path.steps.map(step => step.id).join(' > '),
        path.records.map(record => `${record.state}: ${record.record}`).join(' | ')]);
    }
  }
  const file = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'],
    { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = element('a');
  link.href = url;
  link.download = `${lotSelect.value}-trace.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

lotSelect.addEventListener('change', runTrace);
filters.addEventListener('click', event => {
  const button = event.target.closest('button[data-filter]');
  if (button) setFilter(button.dataset.filter);
});
$('export').addEventListener('click', downloadTrace);
$('upload').addEventListener('click', () => $('file').click());
$('reset').addEventListener('click', () => {
  useDataset(sample, true);
  showMessage('Restored the synthetic workshop dataset.');
  $('upload').focus();
});
$('file').addEventListener('change', async event => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    if (file.size > 400_000) throw new Error('Choose a JSON file smaller than 400 KB.');
    useDataset(JSON.parse(await file.text()), false);
    showMessage('Loaded the dataset into Relate on this device.');
  } catch (error) {
    showMessage(`Could not load that JSON. ${error.message}`, true);
  } finally {
    event.target.value = '';
  }
});

try {
  await init({ module_or_path: wasm });
  useDataset(sample, true);
  showMessage('');
  $('workspace').hidden = false;
  $('upload').disabled = false;
} catch (error) {
  showMessage(`The Relate graph could not start. ${error.message}`, true);
}
