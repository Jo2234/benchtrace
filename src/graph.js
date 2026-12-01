import { RelateDb } from '@relate/relate-wasm';

const kinds = new Set(['lot', 'kit', 'repair', 'bin']);
const linkTypes = {
  stocked: { cypher: 'STOCKED_IN', from: ['lot'], to: 'bin' },
  packed: { cypher: 'PACKED_IN', from: ['lot'], to: 'kit' },
  fitted: { cypher: 'FITTED_TO', from: ['lot', 'kit'], to: 'repair' },
};

const traceQuery = `MATCH p = (lot:Item {id: $lotId})-[:STOCKED_IN|PACKED_IN|FITTED_TO*1..2]->(target:Item)
  WHERE lot.kind = 'lot' AND target.kind IN ['bin', 'repair']
  RETURN target.id AS targetId, target.kind AS targetKind, target.title AS title, target.detail AS detail,
    [n IN nodes(p) | {id: n.id, title: n.title, kind: n.kind}] AS steps,
    [r IN relationships(p) | {kind: type(r), state: r.state, record: r.record}] AS records
  ORDER BY targetId`;

function requiredText(value, limit, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw new Error(`${name} must be 1–${limit} characters.`);
  return value.trim();
}

function validateDataset(input) {
  const name = requiredText(input?.name, 70, 'Dataset name');
  if (!Array.isArray(input.nodes) || !Array.isArray(input.links) ||
      input.nodes.length > 350 || input.links.length > 1000) {
    throw new Error('Include nodes and links arrays with at most 350 nodes and 1,000 links.');
  }
  const nodeKinds = new Map();
  const nodes = input.nodes.map(node => {
    const id = requiredText(node?.id, 32, 'Node ID');
    if (!/^[A-Za-z0-9._-]+$/.test(id) || nodeKinds.has(id))
      throw new Error(`Invalid or duplicate node ID ${id}.`);
    if (!kinds.has(node.kind)) throw new Error(`Unknown node kind for ${id}.`);
    nodeKinds.set(id, node.kind);
    return {
      id, kind: node.kind,
      title: requiredText(node.title, 75, `Title for ${id}`),
      detail: requiredText(node.detail, 120, `Detail for ${id}`),
    };
  });
  if (![...nodeKinds.values()].includes('lot')) throw new Error('Include at least one lot.');
  const byPair = new Map();
  const links = input.links.map(link => {
    if (!Object.hasOwn(linkTypes, link?.kind)) throw new Error('Unknown link kind.');
    const type = linkTypes[link.kind];
    if (!type.from.includes(nodeKinds.get(link.from)) || nodeKinds.get(link.to) !== type.to)
      throw new Error(`Invalid ${link.kind} link from ${link.from} to ${link.to}.`);
    const pair = `${link.from}:${link.to}`;
    const count = (byPair.get(pair) ?? 0) + 1;
    if (count > 3) throw new Error(`Include at most three records for ${link.from} to ${link.to}.`);
    byPair.set(pair, count);
    if (!['confirmed', 'unverified'].includes(link.state)) throw new Error('Unknown link state.');
    return { from: link.from, to: link.to, kind: link.kind, state: link.state,
      record: requiredText(link.record, 140, 'Evidence reference') };
  });
  return { name, nodes, links };
}

function query(db, cypher, params) {
  const result = JSON.parse(db.execute(cypher, JSON.stringify(params)));
  if (result.error) throw new Error(result.error.message ?? String(result.error));
  return result.rows;
}

export function openGraph(input) {
  const data = validateDataset(input);
  const db = new RelateDb();
  try {
    query(db, `UNWIND $rows AS row
      CREATE (:Item {id: row.id, kind: row.kind, title: row.title, detail: row.detail})`, { rows: data.nodes });
    for (const [kind, { cypher }] of Object.entries(linkTypes)) {
      query(db, `UNWIND $rows AS row
        MATCH (a:Item {id: row.from}), (b:Item {id: row.to})
        CREATE (a)-[:${cypher} {state: row.state, record: row.record}]->(b)`,
      { rows: data.links.filter(link => link.kind === kind) });
    }
  } catch (error) {
    db.free();
    throw error;
  }

  const lots = query(db, `MATCH (n:Item {kind: 'lot'})
    RETURN n.id AS id, n.title AS title, n.detail AS detail ORDER BY id`, {});
  return {
    name: data.name,
    lots,
    close: () => db.free(),
    trace(lotId) {
      if (!lots.some(lot => lot.id === lotId)) throw new Error('Unknown lot.');
      const targets = new Map();
      for (const row of query(db, traceQuery, { lotId })) {
        const entry = targets.get(row.targetId) ?? {
          id: row.targetId, kind: row.targetKind, title: row.title, detail: row.detail, paths: [],
        };
        const confirmed = row.records.every(record => record.state === 'confirmed');
        entry.paths.push({ steps: row.steps, records: row.records, confirmed });
        targets.set(entry.id, entry);
      }
      for (const entry of targets.values()) {
        entry.paths.sort((a, b) => Number(b.confirmed) - Number(a.confirmed)
          || a.steps.length - b.steps.length
          || JSON.stringify(a).localeCompare(JSON.stringify(b)));
        entry.confirmed = entry.paths[0].confirmed;
      }
      return [...targets.values()].sort((a, b) => Number(b.confirmed) - Number(a.confirmed)
        || a.id.localeCompare(b.id));
    },
  };
}

export function action(entry) {
  if (!entry.confirmed) return 'Verify record';
  return entry.kind === 'bin' ? 'Isolate stock' : 'Review work order';
}
