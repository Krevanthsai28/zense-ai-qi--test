'use client';

/**
 * Traceability Matrix Component
 * 
 * Visual matrix showing relationships between requirements and tests.
 */

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { 
  GitBranch, 
  RefreshCw, 
  CheckCircle, 
  XCircle,
  ArrowRight,
  Download,
} from 'lucide-react';
import { getTraceabilityMatrix } from '../api';
import type { TraceabilityMatrix as TMatrix, ContentType } from '../types';

interface TraceabilityMatrixProps {
  projectId: string;
}

export function TraceabilityMatrix({ projectId }: TraceabilityMatrixProps) {
  const [matrix, setMatrix] = useState<TMatrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [rowType, setRowType] = useState<ContentType>('requirement');
  const [columnType, setColumnType] = useState<ContentType>('test_case');

  useEffect(() => {
    loadMatrix();
  }, [projectId, rowType, columnType]);

  async function loadMatrix() {
    try {
      setLoading(true);
      const data = await getTraceabilityMatrix(projectId, { rowType, columnType });
      setMatrix(data);
    } catch (error) {
      console.error('Failed to load matrix:', error);
    } finally {
      setLoading(false);
    }
  }

  function exportMatrix() {
    if (!matrix) return;

    // Generate CSV
    const headers = ['', ...matrix.columns];
    const rows = matrix.rows.map(row => {
      const cells = matrix.columns.map(col => {
        const key = `${row}:${col}`;
        return matrix.cells[key] || '';
      });
      return [row, ...cells];
    });

    const csv = [headers, ...rows]
      .map(row => row.map(cell => `"${cell}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `traceability-matrix-${projectId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <GitBranch className="h-5 w-5" />
              Traceability Matrix
            </CardTitle>
            <CardDescription>
              View relationships between {rowType}s and {columnType}s
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={exportMatrix} disabled={!matrix}>
              <Download className="h-4 w-4 mr-2" />
              Export CSV
            </Button>
            <Button variant="outline" size="icon" onClick={loadMatrix}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Controls */}
        <div className="flex items-center gap-4 mb-6">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Rows:</span>
            <Select value={rowType} onValueChange={(v) => setRowType(v as ContentType)}>
              <SelectTrigger className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="requirement">Requirements</SelectItem>
                <SelectItem value="user_story">User Stories</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Columns:</span>
            <Select value={columnType} onValueChange={(v) => setColumnType(v as ContentType)}>
              <SelectTrigger className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="test_case">Test Cases</SelectItem>
                <SelectItem value="user_story">User Stories</SelectItem>
                <SelectItem value="code">Code</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Matrix */}
        {loading ? (
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : !matrix || matrix.rows.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No traceability data available</p>
            <p className="text-sm">Ingest items with relationships to build the matrix</p>
          </div>
        ) : (
          <ScrollArea className="w-full">
            <div className="min-w-max">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="sticky left-0 bg-background border p-2 text-left min-w-[200px]">
                      {rowType}s / {columnType}s
                    </th>
                    {matrix.columns.map((col) => (
                      <th
                        key={col}
                        className="border p-2 text-center min-w-[100px] text-xs"
                        title={col}
                      >
                        {col.length > 12 ? `${col.slice(0, 12)}...` : col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.rows.map((row, rowIndex) => (
                    <tr key={`${row}-${rowIndex}`}>
                      <td className="sticky left-0 bg-background border p-2 font-medium">
                        {row}
                      </td>
                      {matrix.columns.map((col, colIndex) => {
                        const key = `${row}:${col}`;
                        const relationship = matrix.cells[key];
                        return (
                          <td
                            key={`${col}-${colIndex}`}
                            className={`border p-2 text-center ${
                              relationship
                                ? 'bg-green-500/20'
                                : 'bg-red-500/10'
                            }`}
                          >
                            {relationship ? (
                              <CheckCircle className="h-4 w-4 mx-auto text-green-500" />
                            ) : (
                              <XCircle className="h-4 w-4 mx-auto text-red-400/50" />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        )}

        {/* Metrics Summary */}
        {matrix && matrix.metrics && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-6 border-t">
            <div className="text-center">
              <div className="text-2xl font-bold">{matrix.metrics.totalRequirements}</div>
              <div className="text-sm text-muted-foreground">Total Requirements</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-green-500">
                {matrix.metrics.requirementsCoveragePct.toFixed(1)}%
              </div>
              <div className="text-sm text-muted-foreground">Req Coverage</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold">{matrix.metrics.totalTestCases}</div>
              <div className="text-sm text-muted-foreground">Total Test Cases</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-blue-500">
                {matrix.metrics.storiesCoveragePct.toFixed(1)}%
              </div>
              <div className="text-sm text-muted-foreground">Story Coverage</div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
