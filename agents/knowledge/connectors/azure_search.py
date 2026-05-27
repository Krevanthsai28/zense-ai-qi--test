"""
ZenseAI.QI Knowledge Service - Azure AI Search Connector

Reads indexed documents from Azure AI Search.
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

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client = None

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
