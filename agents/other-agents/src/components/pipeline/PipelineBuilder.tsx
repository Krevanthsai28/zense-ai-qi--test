'use client';

import React, { useEffect, useState } from 'react';
import { getAllAgents } from '@/agents/registry';
import type { PipelineNode, PipelineConnection, PipelineConfig, DataTransformation } from '@/types';

export default function PipelineBuilder() {
  const agents = getAllAgents();
  const [nodes, setNodes] = useState<PipelineNode[]>([]);
  const [connections, setConnections] = useState<PipelineConnection[]>([]);
  const [name, setName] = useState<string>('My Pipeline');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const addNode = (agentId: number) => {
    const agent = agents.find(a => a.id === agentId);
    if (!agent) return;
    const id = `node-${agentId}-${Date.now()}`;
    setNodes(prev => [...prev, {
      id,
      agentId,
      position: { x: 0, y: 0 },
      data: {
        label: agent.name,
        description: agent.description,
        icon: agent.icon,
        color: agent.color,
        status: 'idle'
      }
    }]);
  };

  const addConnection = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId) return;
    const id = `conn-${Date.now()}`;
    setConnections(prev => [...prev, { id, source: sourceId, target: targetId, animated: true }]);
  };

  const setMapping = (connId: string, mapping: DataTransformation[]) => {
    setConnections(prev => prev.map(c => c.id === connId ? { ...c, mapping } : c));
  };

  const savePipeline = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const payload: Partial<PipelineConfig> = {
        name,
        description: 'Generated via PipelineBuilder',
        nodes,
        connections,
        metadata: {
          estimatedTime: nodes.reduce((acc, n) => acc + (agents.find(a => a.id === n.agentId)?.estimatedTime || 0), 0),
          totalAgents: nodes.length,
          categories: Array.from(new Set(nodes.map(n => agents.find(a => a.id === n.agentId)?.category))).filter(Boolean) as string[]
        }
      };
      const res = await fetch('/api/pipelines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Save failed');
      setMessage(`Saved pipeline ${json.id}`);
    } catch (e: any) {
      setMessage(e?.message || 'Error');
    } finally {
      setSaving(false);
    }
  };

  const runPipeline = async (id: string) => {
    try {
      const res = await fetch(`/api/pipelines/${id}/run`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Run failed');
      setMessage(`Event-driven run started for ${id}`);
    } catch (e: any) {
      setMessage(e?.message || 'Error');
    }
  };

  return (
    <div className="p-4 bg-white rounded-xl border">
      <h2 className="text-xl font-bold mb-4">Pipeline Builder</h2>
      <div className="mb-4 flex gap-2 items-center">
        <input value={name} onChange={e => setName(e.target.value)} className="border p-2 rounded w-64" placeholder="Pipeline name" />
        <button onClick={savePipeline} className="px-3 py-2 bg-blue-600 text-white rounded" disabled={saving}>Save</button>
        {message && <span className="ml-2 text-sm text-slate-600">{message}</span>}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h3 className="font-semibold mb-2">Capabilities</h3>
          <div className="flex flex-wrap gap-2">
            {agents.map(a => (
              <button key={a.id} onClick={() => addNode(a.id)} className="px-3 py-2 border rounded hover:bg-slate-50" title={a.description}>
                {a.icon} {a.name}
              </button>
            ))}
          </div>
          <h3 className="font-semibold mt-4 mb-2">Nodes</h3>
          <ul className="space-y-2">
            {nodes.map(n => (
              <li key={n.id} className="p-2 border rounded flex justify-between items-center">
                <span>{n.data.label}</span>
                <small className="text-slate-500">{n.id}</small>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-semibold mb-2">Connections</h3>
          <ConnectionEditor nodes={nodes} onAdd={addConnection} onMap={setMapping} connections={connections} />
        </div>
      </div>
    </div>
  );
}

function ConnectionEditor({ nodes, onAdd, onMap, connections }: { nodes: PipelineNode[]; onAdd: (s: string, t: string) => void; onMap: (id: string, m: DataTransformation[]) => void; connections: PipelineConnection[] }) {
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');

  const add = () => { if (source && target) onAdd(source, target); };

  return (
    <div>
      <div className="flex gap-2 items-center mb-3">
        <select value={source} onChange={e => setSource(e.target.value)} className="border p-2 rounded">
          <option value="">Select source</option>
          {nodes.map(n => <option key={n.id} value={n.id}>{n.data.label}</option>)}
        </select>
        <span>→</span>
        <select value={target} onChange={e => setTarget(e.target.value)} className="border p-2 rounded">
          <option value="">Select target</option>
          {nodes.map(n => <option key={n.id} value={n.id}>{n.data.label}</option>)}
        </select>
        <button onClick={add} className="px-3 py-2 bg-green-600 text-white rounded">Connect</button>
      </div>

      <ul className="space-y-2">
        {connections.map(c => (
          <li key={c.id} className="p-2 border rounded">
            <div className="flex justify-between items-center">
              <span>{c.source} → {c.target}</span>
            </div>
            <div className="mt-2">
              <label className="block text-sm">Mapping (optional):</label>
              <div className="flex gap-2 mt-1">
                <button onClick={() => onMap(c.id, [{ type: 'format', config: { from: 'json', to: 'md' } }])} className="px-2 py-1 border rounded">JSON→MD</button>
                <button onClick={() => onMap(c.id, [{ type: 'merge', config: { outputName: 'merged-input.md', outputType: 'md' } }])} className="px-2 py-1 border rounded">Merge</button>
                <button onClick={() => onMap(c.id, [{ type: 'filter', config: { includeExtensions: ['json'] } }])} className="px-2 py-1 border rounded">Filter JSON</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
