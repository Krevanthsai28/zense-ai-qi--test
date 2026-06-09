"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Plus, Loader2, AlertCircle, Trash2 } from "lucide-react";
import { kbConnectorService, type KBConnectorDTO } from "../services/kb-connector.client";
import { AddConnectorDialog } from "./add-connector-dialog";

export function KBConnectorsPage() {
  const [connectors, setConnectors] = useState<KBConnectorDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const loadConnectors = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await kbConnectorService.list();
      setConnectors(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load connectors",
      );
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConnectors();
  }, []);

  const handleDelete = async (connectorId: string) => {
    if (!confirm("Are you sure you want to delete this connector?")) return;

    setDeleting(connectorId);
    try {
      await kbConnectorService.delete(connectorId);
      setConnectors((prev) => prev.filter((c) => c.id !== connectorId));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to delete connector",
      );
      console.error(err);
    } finally {
      setDeleting(null);
    }
  };

  const handleAddSuccess = () => {
    loadConnectors();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold">KB Connectors</h2>
          <p className="text-sm text-gray-600 mt-1">
            Manage data source connectors for the Knowledge Base.
          </p>
        </div>
        <Button onClick={() => setShowAddDialog(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Add Connector
        </Button>
      </div>

      {error && (
        <div className="flex gap-2 rounded-md bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center p-8">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : connectors.length === 0 ? (
        <div className="rounded-md border border-dashed p-8 text-center">
          <p className="text-gray-600">No connectors yet.</p>
          <p className="text-sm text-gray-500 mt-1">
            Add a connector to sync data from external sources.
          </p>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last Sync</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {connectors.map((connector) => (
                <TableRow key={connector.id}>
                  <TableCell className="font-medium">{connector.name}</TableCell>
                  <TableCell className="capitalize">{connector.connectorType}</TableCell>
                  <TableCell>
                    {connector.isEnabled ? (
                      <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
                        Enabled
                      </span>
                    ) : (
                      <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
                        Disabled
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-gray-600">
                    {connector.lastSyncAt
                      ? new Date(connector.lastSyncAt).toLocaleDateString()
                      : "Never"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(connector.id)}
                      disabled={deleting === connector.id}
                    >
                      {deleting === connector.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AddConnectorDialog
        isOpen={showAddDialog}
        onClose={() => setShowAddDialog(false)}
        onSuccess={handleAddSuccess}
      />
    </div>
  );
}
