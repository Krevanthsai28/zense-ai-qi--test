"""
Layer 1 — Document Reader
Reads .docx and .pdf files and extracts raw text with section markers.
"""

import io
import os
import re
from dataclasses import dataclass, field
from typing import List


@dataclass
class DocumentSection:
    """A section of the document with metadata."""
    heading: str
    content: str
    page_number: int
    section_number: int
    document_id: str
    document_name: str


def read_docx(filepath: str) -> List[DocumentSection]:
    """Read a .docx file and split into sections based on headings."""
    from docx import Document as DocxDocument

    # Read into BytesIO first to avoid Windows file-locking issues
    # (antivirus/indexing can briefly lock newly-created temp files,
    # causing python-docx's ZipFile open to raise PackageNotFoundError)
    with open(filepath, "rb") as _fh:
        doc = DocxDocument(io.BytesIO(_fh.read()))
    doc_name = os.path.basename(filepath)
    doc_id = os.path.splitext(doc_name)[0].replace(" ", "_").lower()

    sections: List[DocumentSection] = []
    current_heading = "Introduction"
    current_content_lines: List[str] = []
    section_num = 0
    page_estimate = 1  # docx doesn't have native page numbers; estimate

    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue

        # Detect headings (by style or by pattern like "1. Title", "2.1 Subtitle")
        is_heading = False
        if para.style and para.style.name and "Heading" in para.style.name:
            is_heading = True
        elif re.match(r"^\d+(\.\d+)*\s+[A-Z]", text):
            is_heading = True

        if is_heading:
            # Save the previous section
            if current_content_lines:
                section_num += 1
                sections.append(DocumentSection(
                    heading=current_heading,
                    content="\n".join(current_content_lines),
                    page_number=page_estimate,
                    section_number=section_num,
                    document_id=doc_id,
                    document_name=doc_name,
                ))
            current_heading = text
            current_content_lines = []
            # Rough page estimation (every ~3000 chars ≈ 1 page)
            total_chars = sum(len(s.content) for s in sections)
            page_estimate = max(1, total_chars // 3000 + 1)
        else:
            current_content_lines.append(text)

    # Save last section
    if current_content_lines:
        section_num += 1
        sections.append(DocumentSection(
            heading=current_heading,
            content="\n".join(current_content_lines),
            page_number=page_estimate,
            section_number=section_num,
            document_id=doc_id,
            document_name=doc_name,
        ))

    # Also extract tables as text
    for i, table in enumerate(doc.tables):
        rows_text = []
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            rows_text.append(" | ".join(cells))
        if rows_text:
            section_num += 1
            # Try to find which section this table belongs to
            table_heading = f"Table {i+1} (embedded in document)"
            sections.append(DocumentSection(
                heading=table_heading,
                content="\n".join(rows_text),
                page_number=page_estimate,
                section_number=section_num,
                document_id=doc_id,
                document_name=doc_name,
            ))

    return sections


def read_pdf(filepath: str) -> List[DocumentSection]:
    """Read a .pdf file and split into sections."""
    from PyPDF2 import PdfReader

    reader = PdfReader(filepath)
    doc_name = os.path.basename(filepath)
    doc_id = os.path.splitext(doc_name)[0].replace(" ", "_").lower()

    sections: List[DocumentSection] = []
    current_heading = "Document Content"
    current_content_lines: List[str] = []
    section_num = 0

    for page_num, page in enumerate(reader.pages, 1):
        text = page.extract_text() or ""
        for line in text.split("\n"):
            line = line.strip()
            if not line:
                continue

            # Detect headings by pattern
            if re.match(r"^\d+(\.\d+)*\s+[A-Z]", line) and len(line) < 100:
                if current_content_lines:
                    section_num += 1
                    sections.append(DocumentSection(
                        heading=current_heading,
                        content="\n".join(current_content_lines),
                        page_number=page_num,
                        section_number=section_num,
                        document_id=doc_id,
                        document_name=doc_name,
                    ))
                current_heading = line
                current_content_lines = []
            else:
                current_content_lines.append(line)

    if current_content_lines:
        section_num += 1
        sections.append(DocumentSection(
            heading=current_heading,
            content="\n".join(current_content_lines),
            page_number=len(reader.pages),
            section_number=section_num,
            document_id=doc_id,
            document_name=doc_name,
        ))

    return sections


def read_document(filepath: str, file_bytes: bytes = b"") -> List[DocumentSection]:
    """Read any supported document format.
    
    If *file_bytes* is supplied the content is read directly from memory,
    completely bypassing disk I/O (avoids Windows file-locking races).
    """
    ext = os.path.splitext(filepath)[1].lower()

    if ext == ".docx":
        if file_bytes:
            from docx import Document as DocxDocument
            doc_name = os.path.basename(filepath)
            # Re-use the full read_docx logic but feed BytesIO instead of a path
            import io as _io
            doc = DocxDocument(_io.BytesIO(file_bytes))
            doc_id = os.path.splitext(doc_name)[0].replace(" ", "_").lower()
            sections: List[DocumentSection] = []
            current_heading = "Introduction"
            current_content_lines: List[str] = []
            section_num = 0
            page_estimate = 1
            import re as _re
            for para in doc.paragraphs:
                text = para.text.strip()
                if not text:
                    continue
                is_heading = False
                if para.style and para.style.name and "Heading" in para.style.name:
                    is_heading = True
                elif _re.match(r"^\d+(\.\d+)*\s+[A-Z]", text):
                    is_heading = True
                if is_heading:
                    if current_content_lines:
                        section_num += 1
                        sections.append(DocumentSection(
                            heading=current_heading,
                            content="\n".join(current_content_lines),
                            page_number=page_estimate,
                            section_number=section_num,
                            document_id=doc_id,
                            document_name=doc_name,
                        ))
                    current_heading = text
                    current_content_lines = []
                    total_chars = sum(len(s.content) for s in sections)
                    page_estimate = max(1, total_chars // 3000 + 1)
                else:
                    current_content_lines.append(text)
            if current_content_lines:
                section_num += 1
                sections.append(DocumentSection(
                    heading=current_heading,
                    content="\n".join(current_content_lines),
                    page_number=page_estimate,
                    section_number=section_num,
                    document_id=doc_id,
                    document_name=doc_name,
                ))
            for i, table in enumerate(doc.tables):
                rows_text = []
                for row in table.rows:
                    cells = [cell.text.strip() for cell in row.cells]
                    rows_text.append(" | ".join(cells))
                if rows_text:
                    section_num += 1
                    sections.append(DocumentSection(
                        heading=f"Table {i+1} (embedded in document)",
                        content="\n".join(rows_text),
                        page_number=page_estimate,
                        section_number=section_num,
                        document_id=doc_id,
                        document_name=doc_name,
                    ))
            return sections
        return read_docx(filepath)
    elif ext == ".pdf":
        return read_pdf(filepath)
    elif ext == ".txt" or ext == ".md":
        with open(filepath, "r", encoding="utf-8") as f:
            content = f.read()
        doc_name = os.path.basename(filepath)
        doc_id = os.path.splitext(doc_name)[0].replace(" ", "_").lower()
        return [DocumentSection(
            heading="Full Document",
            content=content,
            page_number=1,
            section_number=1,
            document_id=doc_id,
            document_name=doc_name,
        )]
    else:
        raise ValueError(f"Unsupported file format: {ext}. Use .docx, .pdf, or .txt")
