"use client";

import { useEffect, useState } from "react";
import { kbConnectorService, type KBConnectorDTO } from "../services/kb-connector.client";

export function useConnectors() {
  const [connectors, setConnectors] = useState<KBConnectorDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const deleteConnector = async (connectorId: string) => {
    try {
      await kbConnectorService.delete(connectorId);
      setConnectors((prev) => prev.filter((c) => c.id !== connectorId));
    } catch (err) {
      throw err;
    }
  };

  return {
    connectors,
    loading,
    error,
    refetch: loadConnectors,
    deleteConnector,
  };
}
