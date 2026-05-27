/**
 * Knowledge Base Client for Accessibility Intelligence
 * Queries the KB service — tries /api/smart-retrieve (dynamic RAG) first,
 * falls back to /api/search for backward compatibility.
 */

const KB_SERVICE_URL = process.env.KNOWLEDGE_SERVICE_URL || 'http://localhost:8009';

/**
 * Try dynamic RAG via /api/smart-retrieve (single call, merges all projects).
 * Returns items array or null on failure.
 */
async function smartRetrieve(query, projectIds, options = {}) {
  const { limit = 5 } = options;
  try {
    const res = await fetch(`${KB_SERVICE_URL}/api/smart-retrieve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        project_id: projectIds[0] || 'global',
        limit,
        page_context: 'accessibility',
        rag_mode: 'balanced',
        include_global: true,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const data = await res.json();
      return (data.sources || []).map(s => ({
        title: s.title || '',
        content: s.content || '',
        score: s.relevance_score ?? s.similarity_score ?? 0,
        agent_source: s.agent_source || '',
        content_type: s.content_type || '',
      }));
    }
  } catch (err) {
    console.warn('[knowledge_client] smart-retrieve failed, falling back:', err.message);
  }
  return null;
}

/**
 * Search the Knowledge Base for relevant context across one or more projects.
 *
 * @param {string} query - The search query
 * @param {string[]} projectIds - KB project IDs to search in
 * @param {object} [options] - Optional search parameters
 * @param {number} [options.limit=5] - Max results per project
 * @param {number} [options.minScore=0.3] - Minimum relevance score
 * @param {string} [options.searchMode='hybrid'] - Search mode
 * @returns {Promise<string>} Formatted KB context string (empty string if unavailable)
 */
async function retrieveKnowledgeContext(query, projectIds, options = {}) {
  if (!projectIds || projectIds.length === 0) {
    return '';
  }

  // Separate connector IDs (e.g. "connector::uuid") from project IDs
  const connectorIds = projectIds.filter(id => id.startsWith('connector::')).map(id => id.replace('connector::', ''));
  projectIds = projectIds.filter(id => !id.startsWith('connector::'));

  // Try dynamic RAG first (only for regular project IDs)
  let allItems = projectIds.length > 0 ? await smartRetrieve(query, projectIds, options) : null;

  // Fallback to legacy per-project /api/search
  if (!allItems || allItems.length === 0) {
    const { limit = 5, minScore = 0.3, searchMode = 'hybrid' } = options;
    allItems = [];
    for (const projectId of projectIds) {
      try {
        const res = await fetch(`${KB_SERVICE_URL}/api/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            project_id: projectId,
            search_mode: searchMode,
            limit,
            min_score: minScore,
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const data = await res.json();
          const items = data.items || data.results || [];
          allItems.push(...items);
        }
      } catch (err) {
        console.warn(`[knowledge_client] Failed to search project ${projectId}:`, err.message);
      }
    }
  }

  // Query connector data sources (filtered by data_source_ids)
  if (connectorIds.length > 0) {
    const { limit = 5 } = options;
    try {
      const res = await fetch(`${KB_SERVICE_URL}/api/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          search_mode: 'hybrid',
          limit,
          filters: { data_source_ids: connectorIds, min_score: 0.15 },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const items = data.items || data.results || [];
        allItems.push(...items);
      }
    } catch (err) {
      console.warn('[knowledge_client] Connector search failed:', err.message);
    }
  }

  if (allItems.length === 0) {
    return '';
  }

  // Format into a context string
  const lines = allItems.map((item, i) => {
    const title = item.title || 'Untitled';
    const content = item.content || item.text || '';
    const score = item.score != null ? ` (relevance: ${item.score.toFixed(2)})` : '';
    return `[${i + 1}] ${title}${score}\n${content}`;
  });

  return `\n--- Knowledge Base Context ---\n${lines.join('\n\n')}\n--- End Knowledge Base Context ---\n`;
}

module.exports = { retrieveKnowledgeContext };
