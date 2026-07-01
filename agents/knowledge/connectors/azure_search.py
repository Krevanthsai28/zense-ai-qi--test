"""
ZenseAI.QI Knowledge Service - Azure AI Search Connector

Reads indexed documents from Azure AI Search.

SECURITY POLICY: This connector is READ-ONLY. Writing, updating, deleting, or
indexing documents in Azure AI Search from application code is strictly
prohibited. Any attempt to call a write/index/delete operation will raise
a RuntimeError at runtime. Indexing is managed exclusively through the
dedicated offline ingestion pipeline.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional

from .base import BaseConnector, ConnectorConfig, ConnectorType, ContentItem


class AzureSearchConnector(BaseConnector):
    """
    Connector for Azure AI Search.

    Required credentials:
      - endpoint: Search service endpoint (https://<name>.search.windows.net)
      - admin_key: Admin API key
      - index_name: Index name to read from

    Optional filters:
      - title_field (default: "title")
      - content_field (default: "content")
      - id_field (default: "id")
      - url_field (default: "url")
      - search_text (default: "*")
    """

    # ── Read-only enforcement ────────────────────────────────────────────────
    _WRITE_METHODS = (
        "upload_documents", "merge_documents", "merge_or_upload_documents",
        "delete_documents", "index_documents", "update_document",
    )

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        for method in AzureSearchConnector._WRITE_METHODS:
            if method in cls.__dict__:
                raise TypeError(
                    f"AzureSearchConnector subclass '{cls.__name__}' must not "
                    f"override write method '{method}'. Azure AI Search is read-only."
                )

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client = None
        # Block write methods on the underlying SearchClient once connected.
        # Patched in connect() after the client is created.
        self._write_guard_applied = False

    @staticmethod
    def _make_write_blocked(method_name: str):
        def _blocked(*args, **kwargs):
            raise RuntimeError(
                f"[SECURITY] Azure AI Search write operation '{method_name}' is "
                "blocked. This connector is READ-ONLY. Indexing is managed by "
                "the dedicated offline ingestion pipeline only."
            )
        _blocked.__name__ = method_name
        return _blocked

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.AZURE_SEARCH

    async def connect(self) -> bool:
        endpoint = self._credential("endpoint")
        admin_key = self._credential("admin_key", "adminKey")
        index_name = self._credential("index_name", "indexName")

        if not endpoint or not admin_key or not index_name:
            raise ValueError("Missing Azure Search credentials: endpoint, admin_key, index_name")

        try:
            from azure.core.credentials import AzureKeyCredential
            from azure.search.documents.aio import SearchClient
        except ImportError as exc:
            raise RuntimeError(
                "azure-search-documents is required for Azure Search connector"
            ) from exc

        self.client = SearchClient(
            endpoint=endpoint,
            index_name=index_name,
            credential=AzureKeyCredential(admin_key),
        )
        self.is_connected = await self.test_connection()
        # Apply read-only guard: replace write methods on the live SearchClient
        # with error-raising stubs so any accidental call fails immediately.
        if self.is_connected and self.client and not self._write_guard_applied:
            for method_name in self._WRITE_METHODS:
                if hasattr(self.client, method_name):
                    setattr(self.client, method_name, self._make_write_blocked(method_name))
            self._write_guard_applied = True
        return self.is_connected

    async def disconnect(self) -> None:
        if self.client:
            await self.client.close()
        self.client = None
        self.is_connected = False

    async def test_connection(self) -> bool:
        if not self.client:
            return False
        try:
            await self.client.get_document_count()
            return True
        except Exception:
            return False

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Azure AI Search")

        title_field = self.config.filters.get("title_field", "title")
        content_field = self.config.filters.get("content_field", "content")
        id_field = self.config.filters.get("id_field", "id")
        url_field = self.config.filters.get("url_field", "url")
        search_text = self.config.filters.get("search_text", "*")
        top = limit or 100

        results = await self.client.search(search_text=search_text, top=top)
        items: List[ContentItem] = []

        async for doc in results:
            external_id = str(doc.get(id_field) or doc.get("id") or "")
            title = str(doc.get(title_field) or external_id or "Azure Search Document")
            content = str(doc.get(content_field) or "")

            if not external_id:
                external_id = f"azure:{hash(title + content)}"

            if not content.strip():
                # Skip entries with no meaningful text payload.
                continue

            metadata = {
                "source": "azure_search",
                "index": self._credential("index_name", "indexName"),
                "raw": dict(doc),
            }
            if since:
                metadata["since"] = since.isoformat()

            items.append(
                ContentItem(
                    external_id=external_id,
                    title=title,
                    content=content,
                    content_type="documentation",
                    external_url=self._optional_str(doc.get(url_field)),
                    metadata=metadata,
                )
            )

        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Azure AI Search")

        title_field = self.config.filters.get("title_field", "title")
        content_field = self.config.filters.get("content_field", "content")
        url_field = self.config.filters.get("url_field", "url")

        try:
            doc = await self.client.get_document(key=external_id)
        except Exception:
            return None

        content = str(doc.get(content_field) or "")
        if not content.strip():
            return None

        return ContentItem(
            external_id=external_id,
            title=str(doc.get(title_field) or external_id),
            content=content,
            content_type="documentation",
            external_url=self._optional_str(doc.get(url_field)),
            metadata={
                "source": "azure_search",
                "index": self._credential("index_name", "indexName"),
                "raw": dict(doc),
            },
        )

    async def search_by_query(
        self,
        query: str,
        limit: int = 10,
        product_filter: Optional[str] = None,
        semantic_config: Optional[str] = "guidewire-semantic",
    ) -> List[ContentItem]:
        """Search the index using a real query string.

        Attempts semantic search when ``semantic_config`` is given,
        falling back to standard full-text search on any error.

        Extra Guidewire-specific fields (product, release, artifactType,
        domain, tags) are captured in each item's ``metadata``.
        """
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Azure AI Search")

        title_field = self.config.filters.get("title_field", "title")
        content_field = self.config.filters.get("content_field", "content")
        id_field = self.config.filters.get("id_field", "id")
        url_field = self.config.filters.get("url_field", "url")

        odata_filter = f"product eq '{product_filter}'" if product_filter else None
        index_name = self._credential("index_name", "indexName")

        async def _collect(use_semantic: bool) -> List[ContentItem]:
            """Run the search and collect all documents into a list.
            Wraps both the search() call AND the async iteration so that
            a 400 raised during paged-result streaming is also caught."""
            kwargs: Dict[str, Any] = {
                "search_text": query,
                "top": limit,
            }
            if odata_filter:
                kwargs["filter"] = odata_filter
            if use_semantic and semantic_config:
                try:
                    from azure.search.documents.models import QueryType
                    kwargs["query_type"] = QueryType.SEMANTIC
                    kwargs["semantic_configuration_name"] = semantic_config
                except ImportError:
                    pass  # SDK version doesn't support semantic — fall through

            results = await self.client.search(**kwargs)
            collected: List[ContentItem] = []
            async for doc in results:
                external_id = str(doc.get(id_field) or doc.get("id") or "")
                title = str(doc.get(title_field) or external_id or "Azure Search Document")
                content = str(doc.get(content_field) or "")
                if not content.strip():
                    continue
                if not external_id:
                    external_id = f"azure:{hash(title + content)}"

                metadata: Dict[str, Any] = {
                    "source": "azure_search",
                    "connector": "azure_search",
                    "index": index_name,
                    "product": doc.get("product", ""),
                    "release": doc.get("release", ""),
                    "artifactType": doc.get("artifactType", ""),
                    "domain": doc.get("domain", ""),
                    "tags": list(doc.get("tags") or []),
                }

                collected.append(
                    ContentItem(
                        external_id=external_id,
                        title=title,
                        content=content,
                        content_type="documentation",
                        external_url=self._optional_str(doc.get(url_field)),
                        metadata=metadata,
                    )
                )
            return collected

        # Try semantic search first; fall back to standard full-text on any error
        # (e.g. the index doesn't have the semantic configuration defined).
        try:
            items = await _collect(use_semantic=True)
        except Exception:
            items = await _collect(use_semantic=False)

        return items

    def _credential(self, *names: str) -> str:
        for name in names:
            value = self.config.credentials.get(name)
            if isinstance(value, str) and value.strip():
                return value.strip()
        return ""

    @staticmethod
    def _optional_str(value: Any) -> Optional[str]:
        if value is None:
            return None
        text = str(value).strip()
        return text or None
