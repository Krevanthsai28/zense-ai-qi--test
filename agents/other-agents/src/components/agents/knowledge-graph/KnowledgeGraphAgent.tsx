'use client';

import React, { useState } from 'react';
import { Network, Upload, FileText, AlertTriangle, Play, Download, ChevronDown, ChevronRight, Eye, Users, AlertCircle, BookOpen } from 'lucide-react';

// ─── Interfaces ───────────────────────────────────────────

interface UploadedFile {
  name: string;
  content: string;
  type: string;
  size: number;
}

interface KnowledgeSummary {
  totalPagesAnalyzed: number;
  conceptsIdentified: number;
  processesFound: number;
  decisionsDocumented: number;
  gapsDetected: number;
  visualsGenerated: number;
}

interface ConceptNode {
  id: string;
  name: string;
  type: string;
  description: string;
  children?: ConceptNode[];
}

interface KnowledgeGap {
  id: string;
  category: string;
  description: string;
  affectedPages: string[];
  severity: 'high' | 'medium' | 'low';
}

interface PersonaInsight {
  persona: string;
  focusAreas: string[];
  safeToIgnore: string[];
  risksAndComplexities: string[];
}

interface MermaidDiagram {
  type: string;
  title: string;
  code: string;
}

interface Relationship {
  from: string;
  to: string;
  type: string;
  label: string;
}

interface KnowledgeResults {
  summary: KnowledgeSummary;
  concepts: ConceptNode[];
  relationships: Relationship[];
  gaps: KnowledgeGap[];
  personaInsights: PersonaInsight[];
  mermaidDiagrams: MermaidDiagram[];
  recommendations: string[];
  htmlReport: string;
  markdownReport: string;
}

// ─── Component ────────────────────────────────────────────

const KnowledgeGraphAgent = () => {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<KnowledgeResults | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['summary', 'diagrams']));
  const [error, setError] = useState<string | null>(null);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      if (file.size > 30 * 1024 * 1024) {
        setError(`File ${file.name} is too large. Maximum size is 30MB.`);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        let fileType = 'text';
        const ext = file.name.toLowerCase();
        if (ext.endsWith('.html') || ext.endsWith('.htm')) fileType = 'html';
        else if (ext.endsWith('.json')) fileType = 'json';
        else if (ext.endsWith('.md') || ext.endsWith('.markdown')) fileType = 'md';

        const newFile: UploadedFile = { name: file.name, content, type: fileType, size: file.size };

        setUploadedFiles(prev => {
          const filtered = prev.filter(f => f.name !== file.name);
          return [...filtered, newFile];
        });
        setError(null);
      };
      reader.readAsText(file);
    });
  };

  const removeFile = (fileName: string) => {
    setUploadedFiles(prev => prev.filter(f => f.name !== fileName));
  };

  const runAnalysis = async () => {
    if (uploadedFiles.length === 0) return;
    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch('/api/knowledge-graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: uploadedFiles })
      });

      if (response.ok) {
        const data = await response.json();
        setResults(data);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate knowledge graph');
      }
    } catch (err) {
      console.error('Error running knowledge graph analysis:', err);
      setError(err instanceof Error ? err.message : 'Error generating knowledge graph. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const toggleSection = (section: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  };

  const downloadReports = () => {
    if (!results) return;
    const htmlBlob = new Blob([results.htmlReport], { type: 'text/html' });
    const htmlUrl = URL.createObjectURL(htmlBlob);
    const htmlLink = document.createElement('a');
    htmlLink.href = htmlUrl;
    htmlLink.download = `knowledge-graph-${Date.now()}.html`;
    htmlLink.click();

    const mdBlob = new Blob([results.markdownReport], { type: 'text/markdown' });
    const mdUrl = URL.createObjectURL(mdBlob);
    const mdLink = document.createElement('a');
    mdLink.href = mdUrl;
    mdLink.download = `knowledge-graph-${Date.now()}.md`;
    mdLink.click();
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const severityColor = (severity: string) => {
    if (severity === 'high') return 'text-red-600 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800';
    if (severity === 'medium') return 'text-amber-600 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800';
    return 'text-blue-600 bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800';
  };

  const canRun = uploadedFiles.length > 0;

  return (
    <div className="bg-white dark:bg-slate-800/60 rounded-lg shadow-lg p-6 border border-slate-200 dark:border-slate-700/50">
      {/* Header */}
      <div className="flex items-center mb-6">
        <div className="bg-cyan-100 dark:bg-cyan-950/30 p-3 rounded-full mr-4">
          <Network className="h-8 w-8 text-cyan-600" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Knowledge Graph Agent</h2>
          <p className="text-slate-600 dark:text-slate-400">Transform documentation into structured knowledge with visual mind maps, flows &amp; BPMN</p>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-lg flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-red-500" />
          <span className="text-red-700 dark:text-red-300">{error}</span>
          <button onClick={() => setError(null)} className="ml-auto text-red-500 hover:text-red-700">×</button>
        </div>
      )}

      {/* File Upload */}
      <div className="mb-6">
        <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-6">
          <div className="text-center">
            <FileText className="mx-auto h-12 w-12 text-slate-400" />
            <div className="mt-4">
              <label className="cursor-pointer">
                <span className="mt-2 block text-sm font-medium text-slate-900 dark:text-slate-100">
                  Upload Confluence / Documentation Files
                </span>
                <span className="block text-sm text-slate-500 dark:text-slate-400">
                  Text (.txt), HTML, JSON, or Markdown files — ConfluenceOutput.txt or any documentation (Max 30MB each)
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".txt,.html,.htm,.json,.md,.markdown"
                  multiple
                  onChange={handleFileUpload}
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Uploaded Files */}
      {uploadedFiles.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100 mb-3">Uploaded Files</h3>
          <div className="space-y-2">
            {uploadedFiles.map((file, index) => (
              <div key={index} className="flex items-center justify-between bg-slate-50 dark:bg-slate-700/40 p-3 rounded border border-slate-200 dark:border-slate-600">
                <div className="flex items-center">
                  <FileText className={`h-5 w-5 mr-2 ${
                    file.type === 'html' ? 'text-blue-600' :
                    file.type === 'json' ? 'text-purple-600' :
                    file.type === 'md' ? 'text-green-600' :
                    'text-cyan-600'
                  }`} />
                  <div>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{file.name}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">({file.type.toUpperCase()} - {formatFileSize(file.size)})</span>
                  </div>
                </div>
                <button onClick={() => removeFile(file.name)} className="text-red-600 hover:text-red-800 text-sm">Remove</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Run Button */}
      <div className="mb-6">
        <button
          onClick={runAnalysis}
          disabled={!canRun || isProcessing}
          className={`w-full py-3 px-4 rounded-md font-medium flex items-center justify-center ${
            canRun && !isProcessing
              ? 'bg-cyan-600 text-white hover:bg-cyan-700'
              : 'bg-slate-300 dark:bg-slate-600 text-slate-500 dark:text-slate-400 cursor-not-allowed'
          }`}
        >
          {isProcessing ? (
            <div className="flex items-center">
              <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full mr-2"></div>
              Generating Knowledge Graph...
            </div>
          ) : (
            <>
              <Play className="h-5 w-5 mr-2" />
              Generate Knowledge Graph
            </>
          )}
        </button>
        {!canRun && (
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 text-center">
            Upload documentation files to begin knowledge extraction
          </p>
        )}
      </div>

      {/* ─── Results ─── */}
      {results && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">Knowledge Graph Results</h3>
            <button
              onClick={downloadReports}
              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 flex items-center"
            >
              <Download className="h-4 w-4 mr-2" />
              Download Reports
            </button>
          </div>

          {/* Summary Grid */}
          <div className="bg-slate-50 dark:bg-slate-700/30 p-6 rounded-lg mb-6">
            <h4 className="font-medium mb-4 text-slate-900 dark:text-slate-100">📊 Knowledge Summary</h4>
            <div className="grid md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-cyan-600">{results.summary.totalPagesAnalyzed}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Pages</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-indigo-600">{results.summary.conceptsIdentified}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Concepts</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-green-600">{results.summary.processesFound}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Processes</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-amber-600">{results.summary.decisionsDocumented}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Decisions</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-red-600">{results.summary.gapsDetected}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Gaps</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-purple-600">{results.summary.visualsGenerated}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Visuals</div>
              </div>
            </div>
          </div>

          {/* Concept Hierarchy */}
          {results.concepts.length > 0 && (
            <div className="mb-6">
              <div
                className="flex items-center cursor-pointer mb-3"
                onClick={() => toggleSection('concepts')}
              >
                {expandedSections.has('concepts') ? <ChevronDown className="h-5 w-5 mr-2 text-slate-500" /> : <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />}
                <BookOpen className="h-5 w-5 mr-2 text-cyan-600" />
                <h4 className="font-medium text-slate-900 dark:text-slate-100">Concept Hierarchy ({results.concepts.length} domains)</h4>
              </div>
              {expandedSections.has('concepts') && (
                <div className="space-y-3 pl-4">
                  {results.concepts.map((concept) => (
                    <div key={concept.id} className="border border-slate-200 dark:border-slate-600 rounded-lg p-4 bg-slate-50 dark:bg-slate-700/20">
                      <div className="font-medium text-slate-900 dark:text-slate-100 mb-1">📦 {concept.name}</div>
                      {concept.children && concept.children.length > 0 && (
                        <div className="pl-4 border-l-2 border-cyan-200 dark:border-cyan-700 mt-2 space-y-1">
                          {concept.children.map((child) => (
                            <div key={child.id} className="text-sm text-slate-600 dark:text-slate-400">→ {child.name}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Relationships */}
          {results.relationships.length > 0 && (
            <div className="mb-6">
              <div
                className="flex items-center cursor-pointer mb-3"
                onClick={() => toggleSection('relationships')}
              >
                {expandedSections.has('relationships') ? <ChevronDown className="h-5 w-5 mr-2 text-slate-500" /> : <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />}
                <Eye className="h-5 w-5 mr-2 text-indigo-600" />
                <h4 className="font-medium text-slate-900 dark:text-slate-100">Relationships ({results.relationships.length})</h4>
              </div>
              {expandedSections.has('relationships') && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border border-slate-200 dark:border-slate-600">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-700/50">
                        <th className="text-left p-3 border-b border-slate-200 dark:border-slate-600">From</th>
                        <th className="text-left p-3 border-b border-slate-200 dark:border-slate-600">To</th>
                        <th className="text-left p-3 border-b border-slate-200 dark:border-slate-600">Type</th>
                        <th className="text-left p-3 border-b border-slate-200 dark:border-slate-600">Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.relationships.map((rel, i) => (
                        <tr key={i} className="border-b border-slate-100 dark:border-slate-700">
                          <td className="p-3 text-slate-700 dark:text-slate-300">{rel.from}</td>
                          <td className="p-3 text-slate-700 dark:text-slate-300">{rel.to}</td>
                          <td className="p-3"><span className="px-2 py-0.5 rounded text-xs bg-cyan-100 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-400">{rel.type}</span></td>
                          <td className="p-3 text-slate-600 dark:text-slate-400">{rel.label}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Mermaid Diagrams */}
          {results.mermaidDiagrams.length > 0 && (
            <div className="mb-6">
              <div
                className="flex items-center cursor-pointer mb-3"
                onClick={() => toggleSection('diagrams')}
              >
                {expandedSections.has('diagrams') ? <ChevronDown className="h-5 w-5 mr-2 text-slate-500" /> : <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />}
                <Network className="h-5 w-5 mr-2 text-purple-600" />
                <h4 className="font-medium text-slate-900 dark:text-slate-100">Visual Artifacts ({results.mermaidDiagrams.length} diagrams)</h4>
              </div>
              {expandedSections.has('diagrams') && (
                <div className="space-y-4">
                  {results.mermaidDiagrams.map((diagram, i) => (
                    <div key={i} className="border border-slate-200 dark:border-slate-600 rounded-lg overflow-hidden">
                      <div className="bg-purple-50 dark:bg-purple-950/20 px-4 py-3 border-b border-slate-200 dark:border-slate-600">
                        <span className="font-medium text-purple-700 dark:text-purple-400">{diagram.type}: {diagram.title}</span>
                      </div>
                      <div className="p-4 bg-slate-50 dark:bg-slate-700/20">
                        <pre className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap overflow-x-auto font-mono bg-white dark:bg-slate-800 p-4 rounded border border-slate-200 dark:border-slate-600">
                          {diagram.code}
                        </pre>
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          Copy the Mermaid code above and render it at mermaid.live or in any Mermaid-compatible tool. The HTML report renders diagrams automatically.
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Knowledge Gaps */}
          {results.gaps.length > 0 && (
            <div className="mb-6">
              <div
                className="flex items-center cursor-pointer mb-3"
                onClick={() => toggleSection('gaps')}
              >
                {expandedSections.has('gaps') ? <ChevronDown className="h-5 w-5 mr-2 text-slate-500" /> : <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />}
                <AlertCircle className="h-5 w-5 mr-2 text-red-600" />
                <h4 className="font-medium text-slate-900 dark:text-slate-100">Knowledge Gaps ({results.gaps.length})</h4>
              </div>
              {expandedSections.has('gaps') && (
                <div className="space-y-3">
                  {results.gaps.map((gap) => (
                    <div key={gap.id} className={`border rounded-lg p-4 ${severityColor(gap.severity)}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold uppercase">{gap.severity} — {gap.category.replace(/-/g, ' ')}</span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 mb-1">{gap.description}</p>
                      {gap.affectedPages.length > 0 && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Affected: {gap.affectedPages.join(', ')}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Persona Insights */}
          {results.personaInsights.length > 0 && (
            <div className="mb-6">
              <div
                className="flex items-center cursor-pointer mb-3"
                onClick={() => toggleSection('personas')}
              >
                {expandedSections.has('personas') ? <ChevronDown className="h-5 w-5 mr-2 text-slate-500" /> : <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />}
                <Users className="h-5 w-5 mr-2 text-teal-600" />
                <h4 className="font-medium text-slate-900 dark:text-slate-100">Persona Insights ({results.personaInsights.length})</h4>
              </div>
              {expandedSections.has('personas') && (
                <div className="space-y-4">
                  {results.personaInsights.map((persona, i) => (
                    <div key={i} className="border border-slate-200 dark:border-slate-600 rounded-lg p-5 bg-slate-50 dark:bg-slate-700/20">
                      <h5 className="font-medium text-cyan-700 dark:text-cyan-400 mb-3">🧑 {persona.persona}</h5>
                      <div className="grid md:grid-cols-3 gap-4">
                        <div>
                          <span className="text-xs font-semibold text-green-600 dark:text-green-400 uppercase">Focus On</span>
                          <ul className="mt-1 space-y-1">
                            {persona.focusAreas.map((f, j) => (
                              <li key={j} className="text-sm text-slate-600 dark:text-slate-400">• {f}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase">Safe to Ignore</span>
                          <ul className="mt-1 space-y-1">
                            {persona.safeToIgnore.map((s, j) => (
                              <li key={j} className="text-sm text-slate-500 dark:text-slate-400">• {s}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <span className="text-xs font-semibold text-red-600 dark:text-red-400 uppercase">Watch Out For</span>
                          <ul className="mt-1 space-y-1">
                            {persona.risksAndComplexities.map((r, j) => (
                              <li key={j} className="text-sm text-slate-600 dark:text-slate-400">• {r}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recommendations */}
          {results.recommendations.length > 0 && (
            <div>
              <h4 className="font-medium mb-3 text-slate-900 dark:text-slate-100">💡 Key Recommendations</h4>
              <div className="bg-cyan-50 dark:bg-cyan-950/20 p-4 rounded-lg">
                <ol className="space-y-2">
                  {results.recommendations.map((rec, index) => (
                    <li key={index} className="flex items-start">
                      <span className="bg-cyan-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center mr-3 mt-0.5 flex-shrink-0">
                        {index + 1}
                      </span>
                      <span className="text-sm text-slate-700 dark:text-slate-300">{rec}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default KnowledgeGraphAgent;
