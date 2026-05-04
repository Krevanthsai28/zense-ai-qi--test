"""
Layer 1 — Hybrid Chunker
Splits document sections into section-level and paragraph-level chunks
with metadata tagging for RAG retrieval.
"""

from dataclasses import dataclass
from typing import List
from layer1.document_reader import DocumentSection
from config.settings import SECTION_CHUNK_SIZE, PARAGRAPH_CHUNK_SIZE, CHUNK_OVERLAP


@dataclass
class Chunk:
    """A single chunk ready for embedding and indexing."""
    chunk_id: str
    text: str
    chunk_type: str           # "section" or "paragraph"
    heading: str              # Parent section heading
    page_number: int
    section_number: int
    document_id: str
    document_name: str
    char_count: int

    def to_metadata(self) -> dict:
        """Convert to metadata dict for ChromaDB."""
        return {
            "chunk_type": self.chunk_type,
            "heading": self.heading,
            "page_number": self.page_number,
            "section_number": self.section_number,
            "document_id": self.document_id,
            "document_name": self.document_name,
            "char_count": self.char_count,
        }


def chunk_sections(sections: List[DocumentSection], domain: str = "generic") -> List[Chunk]:
    """
    Hybrid chunking strategy:
    1. Section-level chunks — full section text (for broad context queries)
    2. Paragraph-level chunks — individual paragraphs with overlap (for precise retrieval)

    Every chunk gets metadata: heading, page number, section number, document ID.

    Args:
        sections: List of DocumentSection objects to chunk.
        domain: Detected business domain (for future domain-aware chunking).
    """
    chunks: List[Chunk] = []
    chunk_counter = 0

    for section in sections:
        content = section.content.strip()
        if not content:
            continue

        # --- SECTION-LEVEL CHUNK ---
        # If section fits within limit, store as one chunk
        # If too large, split into parts but keep "section" type
        if len(content) <= SECTION_CHUNK_SIZE:
            chunk_counter += 1
            chunks.append(Chunk(
                chunk_id=f"{section.document_id}_sec_{chunk_counter:04d}",
                text=f"[Section: {section.heading}]\n{content}",
                chunk_type="section",
                heading=section.heading,
                page_number=section.page_number,
                section_number=section.section_number,
                document_id=section.document_id,
                document_name=section.document_name,
                char_count=len(content),
            ))
        else:
            # Split large sections into SECTION_CHUNK_SIZE parts
            for i in range(0, len(content), SECTION_CHUNK_SIZE - CHUNK_OVERLAP):
                part = content[i:i + SECTION_CHUNK_SIZE]
                if len(part.strip()) < 50:  # Skip tiny trailing fragments
                    continue
                chunk_counter += 1
                chunks.append(Chunk(
                    chunk_id=f"{section.document_id}_sec_{chunk_counter:04d}",
                    text=f"[Section: {section.heading}]\n{part}",
                    chunk_type="section",
                    heading=section.heading,
                    page_number=section.page_number,
                    section_number=section.section_number,
                    document_id=section.document_id,
                    document_name=section.document_name,
                    char_count=len(part),
                ))

        # --- PARAGRAPH-LEVEL CHUNKS ---
        paragraphs = content.split("\n")
        current_para_text = ""

        for para in paragraphs:
            para = para.strip()
            if not para:
                continue

            # If adding this paragraph exceeds limit, save current and start new
            if len(current_para_text) + len(para) > PARAGRAPH_CHUNK_SIZE:
                if current_para_text:
                    chunk_counter += 1
                    chunks.append(Chunk(
                        chunk_id=f"{section.document_id}_para_{chunk_counter:04d}",
                        text=f"[Section: {section.heading}]\n{current_para_text}",
                        chunk_type="paragraph",
                        heading=section.heading,
                        page_number=section.page_number,
                        section_number=section.section_number,
                        document_id=section.document_id,
                        document_name=section.document_name,
                        char_count=len(current_para_text),
                    ))
                current_para_text = para
            else:
                if current_para_text:
                    current_para_text += "\n" + para
                else:
                    current_para_text = para

        # Save remaining paragraph text
        if current_para_text and len(current_para_text.strip()) > 30:
            chunk_counter += 1
            chunks.append(Chunk(
                chunk_id=f"{section.document_id}_para_{chunk_counter:04d}",
                text=f"[Section: {section.heading}]\n{current_para_text}",
                chunk_type="paragraph",
                heading=section.heading,
                page_number=section.page_number,
                section_number=section.section_number,
                document_id=section.document_id,
                document_name=section.document_name,
                char_count=len(current_para_text),
            ))

    return chunks
