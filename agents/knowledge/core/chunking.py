"""
ZenseAI.QI Knowledge Service - Content Chunking

Content-aware text splitting for optimal RAG performance.
"""

from typing import List, Dict, Any, Optional
import re

from core.config import settings
from core.payments_extractor import get_payments_flow_extractor


class ContentChunker:
    """
    Content-aware text chunker.
    
    Uses different strategies based on content type for optimal chunking.
    """
    
    def __init__(
        self,
        chunk_size: int = None,
        chunk_overlap: int = None,
        min_chunk_size: int = None,
    ):
        self.chunk_size = chunk_size or settings.CHUNK_SIZE
        self.chunk_overlap = chunk_overlap or settings.CHUNK_OVERLAP
        self.min_chunk_size = min_chunk_size or settings.MIN_CHUNK_SIZE
    
    def chunk_text(
        self,
        text: str,
        content_type: str = "other",
        metadata: Dict[str, Any] = None,
    ) -> List[Dict[str, Any]]:
        """
        Split text into chunks based on content type.
        
        Returns list of dicts with 'content' and 'metadata' keys.
        """
        if not text or len(text.strip()) < self.min_chunk_size:
            return [{"content": text.strip(), "metadata": metadata or {}}]
        
        # Choose strategy based on content type
        if content_type in (
            "payment_flow", "mandate_flow",
            "clearing_settlement_flow", "exception_flow",
        ):
            return self._chunk_payments(text, metadata)
        elif content_type in ("requirement", "user_story", "acceptance_criteria"):
            chunks = self._chunk_requirements(text)
        elif content_type in ("test_case", "test_scenario"):
            chunks = self._chunk_test_cases(text)
        elif content_type in ("documentation", "domain_knowledge"):
            chunks = self._chunk_by_sections(text)
        elif content_type == "structured_data":
            chunks = self._chunk_by_rows(text)
        else:
            chunks = self._chunk_recursive(text)
        
        # Add metadata to each chunk
        result = []
        for i, chunk in enumerate(chunks):
            chunk_meta = {
                **(metadata or {}),
                "chunk_index": i,
                "total_chunks": len(chunks),
            }
            result.append({"content": chunk, "metadata": chunk_meta})
        
        return result
    
    def _chunk_payments(
        self,
        text: str,
        metadata: Dict[str, Any] = None,
    ) -> List[Dict[str, Any]]:
        """
        Delegate to PaymentsFlowExtractor to produce structured flow chunks.

        Each returned dict has:
          - "content"  : rich text block ready for embedding
          - "metadata" : full payments flow metadata (actors, rules, seeds, …)
        """
        extractor = get_payments_flow_extractor()
        doc_id = (metadata or {}).get("parent_file", "")
        doc_title = (metadata or {}).get("file_name", "")
        flow_chunks = extractor.extract(text, doc_title=doc_title, doc_id=doc_id)

        result = []
        for i, fc in enumerate(flow_chunks):
            chunk_meta = {
                **(metadata or {}),
                "chunk_index": i,
                "total_chunks": len(flow_chunks),
                **fc.to_metadata(),
            }
            result.append({"content": fc.to_content(), "metadata": chunk_meta})

        # Fallback: if extractor returned nothing, use generic recursive chunker
        if not result:
            chunks = self._chunk_recursive(text)
            for i, chunk in enumerate(chunks):
                chunk_meta = {
                    **(metadata or {}),
                    "chunk_index": i,
                    "total_chunks": len(chunks),
                }
                result.append({"content": chunk, "metadata": chunk_meta})

        return result

    def _chunk_requirements(self, text: str) -> List[str]:
        """
        Chunk requirements/user stories.
        
        Strategy: Split by requirement markers, keep each complete.
        """
        # Common requirement patterns
        patterns = [
            r'(?=\n*\s*(?:US|STORY|REQ|FR|NFR)\s*[-_:]?\s*\d{1,8}\b)',  # IDs: US1, US-1, STORY 1, REQ_12
            r'(?=\n*\s*(?:#+\s+|user\s*story\s*[:\-]))',  # Section/header boundaries
            r'(?=\n*\s*\d+\.\s)',  # Numbered items
            r'(?=\n*[-•]\s)',  # Bullet points
        ]
        
        combined_pattern = '|'.join(patterns)
        parts = re.split(combined_pattern, text)
        
        # Filter and clean
        chunks = []
        for part in parts:
            part = part.strip()
            if len(part) >= self.min_chunk_size:
                if len(part) > self.chunk_size:
                    # Further split large requirements
                    chunks.extend(self._chunk_recursive(part))
                else:
                    chunks.append(part)
        
        return chunks if chunks else [text]
    
    def _chunk_test_cases(self, text: str) -> List[str]:
        """
        Chunk test cases/scenarios.
        
        Strategy: Keep test steps together, split by test case boundaries.
        """
        # Test case patterns
        patterns = [
            r'(?=\n*(?:TC-|Test Case|Scenario)\s*\d*:?)',
            r'(?=\n*(?:@Test|def test_|it\(|describe\())',
            r'(?=\n*#{2,3}\s)',  # Markdown headers
        ]
        
        combined_pattern = '|'.join(patterns)
        parts = re.split(combined_pattern, text)
        
        chunks = []
        for part in parts:
            part = part.strip()
            if len(part) >= self.min_chunk_size:
                if len(part) > self.chunk_size:
                    chunks.extend(self._chunk_recursive(part))
                else:
                    chunks.append(part)
        
        return chunks if chunks else [text]
    
    def _chunk_by_sections(self, text: str) -> List[str]:
        """
        Chunk documentation by sections/headers.
        
        Strategy: Split by markdown headers, keep sections together.
        """
        # Split by headers
        header_pattern = r'(?=\n#{1,4}\s)'
        parts = re.split(header_pattern, text)
        
        chunks = []
        for part in parts:
            part = part.strip()
            if len(part) >= self.min_chunk_size:
                if len(part) > self.chunk_size:
                    chunks.extend(self._chunk_recursive(part))
                else:
                    chunks.append(part)
        
        return chunks if chunks else [text]
    
    def _chunk_by_rows(self, text: str) -> List[str]:
        """
        Chunk row-oriented tabular content (e.g. CSV, one "--- Row N ---"
        block per record, as produced by FileUploadHandler._extract_csv).

        Strategy: one row = one chunk, so each record's fields stay
        semantically intact for embedding/retrieval instead of being
        split mid-field or merged with unrelated rows.
        """
        parts = re.split(r'(?=\n?--- Row \d+ ---)', text)

        chunks = []
        for part in parts:
            part = part.strip()
            if not part:
                continue
            if len(part) > self.chunk_size:
                chunks.extend(self._chunk_recursive(part))
            else:
                chunks.append(part)

        return chunks if chunks else [text]

    def _chunk_recursive(self, text: str) -> List[str]:
        """
        Recursive character-based chunking with overlap.
        
        Fallback strategy for generic content.
        """
        if len(text) <= self.chunk_size:
            return [text]
        
        chunks = []
        start = 0
        
        while start < len(text):
            end = start + self.chunk_size
            
            # Try to break at sentence boundary
            if end < len(text):
                # Look for sentence end
                search_start = max(start + self.chunk_size // 2, start)
                sentence_end = self._find_sentence_boundary(text, search_start, end)
                if sentence_end > start:
                    end = sentence_end
            
            chunk = text[start:end].strip()
            if len(chunk) >= self.min_chunk_size:
                chunks.append(chunk)
            
            # Move start with overlap
            start = end - self.chunk_overlap
            if start <= 0:
                start = end
        
        return chunks
    
    def _find_sentence_boundary(self, text: str, start: int, end: int) -> int:
        """Find the best sentence boundary in range."""
        # Look for sentence endings
        endings = ['. ', '.\n', '! ', '!\n', '? ', '?\n', '\n\n']
        
        best_pos = end
        for ending in endings:
            pos = text.rfind(ending, start, end)
            if pos > start and pos < best_pos:
                best_pos = pos + len(ending)
        
        return best_pos


# Singleton instance
content_chunker = ContentChunker()


def get_content_chunker() -> ContentChunker:
    """Get content chunker instance."""
    return content_chunker
