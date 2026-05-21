from __future__ import annotations

import html
import io
import json
import os
import re
import zipfile
from collections import Counter
from pathlib import PurePosixPath
from pathlib import Path
from typing import Any, Dict, List, Tuple
from urllib.parse import urlparse

import requests


ENDPOINT_RE = re.compile(r"/(?:[A-Za-z0-9._{}:-]+/)*[A-Za-z0-9._{}:-]+")

LANGUAGE_KEYWORDS = {
    "python": "python",
    "java": "java",
    "kotlin": "kotlin",
    "go": "go",
    "golang": "go",
    "node": "javascript",
    "typescript": "typescript",
    "javascript": "javascript",
    "swift": "swift",
}

FRAMEWORK_KEYWORDS = {
    "fastapi": "fastapi",
    "django": "django",
    "flask": "flask",
    "spring": "spring",
    "react": "react",
    "angular": "angular",
    "express": "express",
}

AUTH_KEYWORDS = {
    "oauth": "oauth2",
    "oauth2": "oauth2",
    "jwt": "jwt",
    "mfa": "mfa",
    "sso": "sso",
    "apikey": "api_key",
}

INFRA_KEYWORDS = {
    "kubernetes": "kubernetes",
    "k8s": "kubernetes",
    "aws": "aws",
    "gcp": "gcp",
    "azure": "azure",
    "docker": "docker",
}

TEXT_LIKE_SUFFIXES = {".txt", ".md", ".rst", ".log", ".csv", ".yaml", ".yml", ".html", ".htm", ".xml", ".drawio", ".puml", ".mmd"}
URL_PREFIXES = ("http://", "https://")
GITHUB_HOSTS = {"github.com", "www.github.com"}
GITHUB_TOKEN_ENV_KEYS = ("GITHUB_TOKEN", "GITHUB_API_TOKEN")

LANGUAGE_BY_SUFFIX = {
    ".py": "python",
    ".java": "java",
    ".kt": "kotlin",
    ".go": "go",
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".swift": "swift",
}

MANIFEST_FILE_NAMES = {
    "requirements.txt",
    "pyproject.toml",
    "package.json",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
    "readme.md",
    "readme.txt",
    "readme.rst",
}

IGNORE_PATH_MARKERS = (
    "/.git/",
    "/node_modules/",
    "/dist/",
    "/build/",
    "/target/",
    "/.next/",
    "/vendor/",
)

MAX_REPO_FILES_TO_SCAN = 1200
MAX_FILE_BYTES = 250_000

SECRET_INDICATORS = [
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private_key_block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("token_like_assignment", re.compile(r"(?i)\b(api[_-]?key|secret|token)\b\s*[:=]\s*['\"][^'\"]{12,}['\"]")),
]


def _extract_lists_from_text(text: str) -> Tuple[List[str], List[str], List[str], List[str]]:
    low = text.lower()

    def detect(mapping: Dict[str, str]) -> List[str]:
        seen: List[str] = []
        for marker, label in mapping.items():
            if marker in low and label not in seen:
                seen.append(label)
        return seen

    return (
        detect(LANGUAGE_KEYWORDS),
        detect(FRAMEWORK_KEYWORDS),
        detect(INFRA_KEYWORDS),
        detect(AUTH_KEYWORDS),
    )


def _extract_acceptance(lines: List[str]) -> List[str]:
    criteria: List[str] = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith(("-", "*", "1.", "2.", "3.", "4.")):
            candidate = stripped.lstrip("-*0123456789. ").strip()
            if candidate and len(candidate) > 4:
                criteria.append(candidate)
    return criteria[:12]


def _detect_classification(text: str) -> str:
    low = text.lower()
    if any(marker in low for marker in ["pci", "card", "payment", "bank", "financial", "restricted"]):
        return "restricted"
    if any(marker in low for marker in ["pii", "sensitive", "personal", "confidential"]):
        return "confidential"
    return "internal"


def _detect_criticality(text: str) -> str:
    low = text.lower()
    if any(marker in low for marker in ["critical", "p0", "p1", "payment", "transaction", "auth"]):
        return "high"
    if any(marker in low for marker in ["important", "customer", "public"]):
        return "medium"
    return "low"


def _detect_exposure(text: str) -> bool:
    low = text.lower()
    return any(marker in low for marker in ["internet", "public", "external", "mobile app", "customer-facing"])


def _extract_dependencies_from_text(path: str, text: str) -> List[str]:
    name = Path(path).name.lower()
    dependencies: List[str] = []

    if name == "requirements.txt":
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or stripped.startswith("-"):
                continue
            dep = re.split(r"[<>=!~\[]", stripped, maxsplit=1)[0].strip()
            if dep:
                dependencies.append(dep)

    elif name == "package.json":
        try:
            obj = json.loads(text)
            for key in ("dependencies", "devDependencies", "peerDependencies"):
                section = obj.get(key, {})
                if isinstance(section, dict):
                    dependencies.extend([str(pkg).strip() for pkg in section.keys() if str(pkg).strip()])
        except json.JSONDecodeError:
            pass

    elif name == "go.mod":
        for line in text.splitlines():
            stripped = line.strip()
            if stripped.startswith("require "):
                parts = stripped.split()
                if len(parts) >= 2:
                    dependencies.append(parts[1].strip())

    elif name == "pom.xml":
        dependencies.extend(
            [
                dep.strip()
                for dep in re.findall(r"<artifactId>\s*([^<\s]+)\s*</artifactId>", text, flags=re.IGNORECASE)
                if dep.strip() and dep.strip().lower() != "project"
            ]
        )

    elif name == "pyproject.toml":
        block_match = re.search(r"(?s)dependencies\s*=\s*\[(.*?)\]", text)
        if block_match:
            block = block_match.group(1)
            entries = re.findall(r"""["']([^"']+)["']""", block)
            for entry in entries:
                dep = re.split(r"[<>=!~\[]", entry, maxsplit=1)[0].strip()
                if dep:
                    dependencies.append(dep)

    return dependencies


def _is_probably_text_file(path: str) -> bool:
    pure = PurePosixPath(path)
    suffix = pure.suffix.lower()
    name = pure.name.lower()

    if suffix in TEXT_LIKE_SUFFIXES or suffix in LANGUAGE_BY_SUFFIX:
        return True
    if name in MANIFEST_FILE_NAMES:
        return True
    return False


def _parse_github_repo_url(url: str) -> Dict[str, str]:
    parsed = urlparse(url)
    host = parsed.netloc.strip().lower()
    if host not in GITHUB_HOSTS:
        return {}

    parts = [part for part in parsed.path.split("/") if part]
    if len(parts) < 2:
        return {}

    owner = parts[0]
    repo = parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]

    ref = ""
    subpath = ""
    if len(parts) >= 4 and parts[2] in {"tree", "blob"}:
        ref = parts[3]
        if len(parts) > 4:
            subpath = "/".join(parts[4:])

    return {"owner": owner, "repo": repo, "ref": ref, "subpath": subpath}


def _github_headers() -> Dict[str, str]:
    headers = {"Accept": "application/vnd.github+json"}
    for key in GITHUB_TOKEN_ENV_KEYS:
        token = os.getenv(key, "").strip()
        if token:
            headers["Authorization"] = f"Bearer {token}"
            break
    return headers


def _load_payload_from_github_repo(url: str) -> Dict[str, Any]:
    parsed = _parse_github_repo_url(url)
    if not parsed:
        raise ValueError(f"Unsupported GitHub URL format: {url}")

    owner = parsed["owner"]
    repo = parsed["repo"]
    requested_ref = parsed["ref"]
    subpath = parsed["subpath"]
    headers = _github_headers()

    try:
        repo_api = f"https://api.github.com/repos/{owner}/{repo}"
        repo_response = requests.get(repo_api, headers=headers, timeout=45)
        repo_response.raise_for_status()
        repo_info = repo_response.json()

        ref = requested_ref or str(repo_info.get("default_branch") or "main")
        archive_api = f"https://api.github.com/repos/{owner}/{repo}/zipball/{ref}"
        archive_response = requests.get(archive_api, headers=headers, timeout=120, allow_redirects=True)
        if archive_response.status_code >= 400 and requested_ref:
            fallback_ref = str(repo_info.get("default_branch") or "main")
            archive_api = f"https://api.github.com/repos/{owner}/{repo}/zipball/{fallback_ref}"
            archive_response = requests.get(archive_api, headers=headers, timeout=120, allow_redirects=True)
            ref = fallback_ref
        archive_response.raise_for_status()
    except requests.RequestException as exc:
        raise ValueError(
            f"Unable to access GitHub repository `{owner}/{repo}`. "
            "For private repos set GITHUB_TOKEN; for public repos verify URL and API rate limits."
        ) from exc

    endpoints: set[str] = set()
    dependencies: List[str] = []
    languages_counter: Counter[str] = Counter()
    services_counter: Counter[str] = Counter()
    secret_findings: List[str] = []
    corpus_parts: List[str] = []
    total_files = 0
    scanned_files = 0

    with zipfile.ZipFile(io.BytesIO(archive_response.content)) as archive:
        names = [name for name in archive.namelist() if not name.endswith("/")]
        for index, name in enumerate(names):
            if index >= MAX_REPO_FILES_TO_SCAN:
                break
            pieces = name.split("/")
            if len(pieces) < 2:
                continue
            rel_path = "/".join(pieces[1:])
            rel_lower = rel_path.lower()
            total_files += 1

            if any(marker in f"/{rel_lower}/" for marker in IGNORE_PATH_MARKERS):
                continue
            if subpath:
                subpath_norm = subpath.strip("/")
                if not (rel_path == subpath_norm or rel_path.startswith(f"{subpath_norm}/")):
                    continue

            pure = PurePosixPath(rel_path)
            if len(pure.parts) >= 2:
                top = pure.parts[0].lower()
                if any(token in top for token in ["service", "api", "gateway", "auth", "core"]):
                    services_counter[top] += 1

            suffix = pure.suffix.lower()
            if suffix in LANGUAGE_BY_SUFFIX:
                languages_counter[LANGUAGE_BY_SUFFIX[suffix]] += 1

            if not _is_probably_text_file(rel_path):
                continue

            info = archive.getinfo(name)
            if info.file_size > MAX_FILE_BYTES:
                continue

            try:
                content = archive.read(name)
            except KeyError:
                continue
            text = content.decode("utf-8", errors="ignore")
            if not text.strip():
                continue

            scanned_files += 1
            corpus_parts.append(text[:8000])
            endpoints.update(ENDPOINT_RE.findall(text))
            dependencies.extend(_extract_dependencies_from_text(rel_path, text))

            for indicator_name, pattern in SECRET_INDICATORS:
                if pattern.search(text):
                    secret_findings.append(f"{indicator_name}:{rel_path}")

    corpus_text = "\n".join(corpus_parts[:500])
    langs_from_text, frameworks, infra, auth = _extract_lists_from_text(corpus_text)
    for language in langs_from_text:
        languages_counter[language] += 1

    languages = [name for name, _ in languages_counter.most_common(8)]
    unique_dependencies = sorted({dep for dep in dependencies if dep})[:120]
    unique_endpoints = sorted(endpoints)[:120]
    service_tokens = [name for name, _ in services_counter.most_common(8)]

    if not service_tokens and any(token in corpus_text.lower() for token in ["microservice", "service", "gateway"]):
        service_tokens = ["RepoService"]

    artifact_type = "api" if unique_endpoints else "web_app"
    if any(token in corpus_text.lower() for token in ["android", "ios", "xcode", "swiftui", "react native"]):
        artifact_type = "mobile_app"

    secret_count = len(secret_findings)
    business_criticality = "high" if secret_count > 0 or any(marker in corpus_text.lower() for marker in ["payment", "bank", "auth"]) else "medium"
    internet_exposed = _detect_exposure(corpus_text) or bool(unique_endpoints)
    data_classification = "internal" if bool(repo_info.get("private")) else _detect_classification(corpus_text)

    summary = f"GitHub repository security scan for {owner}/{repo}"
    description_lines = [
        f"Repository URL: {url}",
        f"Repository ref scanned: {ref}",
        f"Visibility: {'private' if repo_info.get('private') else 'public'}",
        f"Files scanned: {scanned_files} text-like files out of {total_files} repository files.",
        f"Detected endpoint candidates: {len(unique_endpoints)}",
        f"Detected dependency candidates: {len(unique_dependencies)}",
        f"Potential secret indicators: {secret_count}",
    ]
    if unique_dependencies:
        description_lines.append(f"Sample dependencies: {', '.join(unique_dependencies[:20])}")
    if secret_findings:
        description_lines.append(f"Secret indicator files: {', '.join(secret_findings[:12])}")
    if service_tokens:
        description_lines.append(f"Service candidates: {', '.join(service_tokens)}")
    if repo_info.get("description"):
        description_lines.append(f"Repository description: {repo_info.get('description')}")

    acceptance = [
        "No hardcoded secrets or tokens remain in repository files.",
        "High and critical dependency vulnerabilities are remediated or risk-accepted with owner signoff.",
        "Authentication and authorization checks are validated for all exposed API endpoints.",
    ]
    if unique_endpoints:
        acceptance.append("All exposed endpoints have negative authorization and input validation tests.")

    tags = ["github-repo-scan", f"github:{owner}/{repo}", f"ref:{ref}"]
    if repo_info.get("private"):
        tags.append("github-private-repo")
    else:
        tags.append("github-public-repo")
    if secret_count > 0:
        tags.append("secret-indicator-detected")
    if unique_endpoints:
        tags.append("api-surface-detected")

    payload = {
        "source_type": "github",
        "project": owner,
        "issue_key": f"{owner}/{repo}@{ref}",
        "summary": summary,
        "description": "\n".join(description_lines),
        "acceptance_criteria": acceptance,
        "artifact_type": artifact_type,
        "application_name": repo,
        "repository": url,
        "services": service_tokens,
        "api_inventory": unique_endpoints,
        "tech_stack": {
            "languages": languages,
            "frameworks": frameworks,
            "infra": infra,
            "auth": auth,
        },
        "security_context": {
            "data_classification": data_classification,
            "internet_exposed": internet_exposed,
            "business_criticality": business_criticality,
            "deployment_env": "unknown",
        },
        "tags": tags,
    }
    return payload


def build_payload_from_document_text(text: str, *, source_id: str = "LOCAL_DOC") -> Dict[str, Any]:
    lines = [line for line in text.splitlines() if line.strip()]
    summary = lines[0][:140] if lines else "Local document intake"
    description = "\n".join(lines[:200]) if lines else ""

    endpoints = sorted(set(ENDPOINT_RE.findall(text)))
    acceptance = _extract_acceptance(lines)
    languages, frameworks, infra, auth = _extract_lists_from_text(text)

    artifact_type = "api" if endpoints else "web_app"
    services = []
    if any(marker in text.lower() for marker in ["microservice", "service"]):
        services = ["ServiceFromDoc"]

    payload = {
        "source_type": "custom",
        "project": "LOCALDOC",
        "issue_key": source_id,
        "summary": summary,
        "description": description,
        "acceptance_criteria": acceptance,
        "artifact_type": artifact_type,
        "application_name": Path(source_id).stem if source_id else "LocalDocumentApp",
        "services": services,
        "api_inventory": endpoints,
        "tech_stack": {
            "languages": languages,
            "frameworks": frameworks,
            "infra": infra,
            "auth": auth,
        },
        "security_context": {
            "data_classification": _detect_classification(text),
            "internet_exposed": _detect_exposure(text),
            "business_criticality": _detect_criticality(text),
            "deployment_env": "unknown",
        },
        "tags": ["local-document-intake"],
    }
    return payload


def _extract_pdf_text(content: bytes, *, source_id: str = "document.pdf") -> str:
    try:
        from pypdf import PdfReader  # type: ignore
    except Exception as exc:
        raise ValueError(
            "PDF parsing requires the `pypdf` package. Install dependencies with `pip install -r requirements.txt`."
        ) from exc

    reader = PdfReader(io.BytesIO(content))
    lines: List[str] = []
    for page in reader.pages:
        extracted = page.extract_text() or ""
        if extracted.strip():
            lines.append(extracted)

    text = "\n".join(lines).strip()
    if not text:
        raise ValueError(
            f"Unable to extract text from PDF `{source_id}`. Use a text-based PDF or provide .txt/.md/.json."
        )
    return text


def _extract_text_from_html(raw_html: str) -> str:
    text = re.sub(r"(?is)<script.*?>.*?</script>", " ", raw_html)
    text = re.sub(r"(?is)<style.*?>.*?</style>", " ", text)
    text = re.sub(r"(?is)<(br|p|div|li|h1|h2|h3|h4|h5|h6|tr|td|th)[^>]*>", "\n", text)
    text = re.sub(r"(?is)<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def _load_payload_from_url(url: str) -> Dict[str, Any]:
    parsed = urlparse(url)
    if parsed.netloc.strip().lower() in GITHUB_HOSTS:
        return _load_payload_from_github_repo(url)

    response = requests.get(url, timeout=45)
    response.raise_for_status()

    content_type = (response.headers.get("content-type") or "").lower()
    if "application/pdf" in content_type or url.lower().endswith(".pdf"):
        text = _extract_pdf_text(response.content, source_id=url)
        return build_payload_from_document_text(text, source_id=url)

    if "text/html" in content_type:
        text = _extract_text_from_html(response.text)
        return build_payload_from_document_text(text, source_id=url)

    text = response.text
    return build_payload_from_document_text(text, source_id=url)


def load_payload_from_local_path(path: str) -> Dict[str, Any]:
    if path.lower().startswith(URL_PREFIXES):
        return _load_payload_from_url(path)

    file_path = Path(path)
    if not file_path.exists():
        raise FileNotFoundError(f"Local document not found: {path}")

    suffix = file_path.suffix.lower()
    if suffix == ".json":
        data = json.loads(file_path.read_text())
        if isinstance(data, dict):
            return data
        raise ValueError("JSON input must be an object payload")

    if suffix == ".pdf":
        text = _extract_pdf_text(file_path.read_bytes(), source_id=file_path.name)
        return build_payload_from_document_text(text, source_id=file_path.name)

    if suffix in TEXT_LIKE_SUFFIXES:
        text = file_path.read_text(errors="ignore")
        return build_payload_from_document_text(text, source_id=file_path.name)

    raise ValueError(
        "Unsupported local document type. Use .json, .pdf, .txt, .md, .rst, .log, .csv, .yaml, .yml, .html, .htm, .xml, .drawio, .puml, or .mmd"
    )


def load_payload_from_uploaded_file(file_name: str, content: bytes) -> Dict[str, Any]:
    suffix = Path(file_name).suffix.lower()
    if suffix == ".json":
        decoded = content.decode("utf-8", errors="ignore")
        data = json.loads(decoded)
        if isinstance(data, dict):
            return data
        raise ValueError("Uploaded JSON must be an object payload")

    if suffix == ".pdf":
        text = _extract_pdf_text(content, source_id=file_name)
        return build_payload_from_document_text(text, source_id=file_name)

    if suffix in TEXT_LIKE_SUFFIXES:
        text = content.decode("utf-8", errors="ignore")
        return build_payload_from_document_text(text, source_id=file_name)

    raise ValueError(
        "Unsupported uploaded document type. Use .json, .pdf, .txt, .md, .rst, .log, .csv, .yaml, .yml, .html, .htm, .xml, .drawio, .puml, or .mmd"
    )
