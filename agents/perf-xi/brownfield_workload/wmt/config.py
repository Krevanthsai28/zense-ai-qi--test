from dataclasses import dataclass,field
from pathlib import Path
import yaml

@dataclass
class ElasticConfig:
    host: str = 'http://localhost:9200'
    api_key: str = ''
    index_pattern: str = 'traces-apm-wmt-*'
    page_size: int = 5000
    start_time: str = 'now-15d'
    end_time: str = 'now'

@dataclass
class AnalysisConfig:
    idle_timeout_minutes: int = 30
    min_session_length: int = 2
    bot_filter_enabled: bool = True
    persona_max_k: int = 8
    persona_min_k: int = 2

@dataclass
class ReportConfig:
    format: str = 'html'
    output_dir: str = r'C:\Users\loges\OneDrive\Desktop\Infra\wmt_reports'
    include_raw_stats: bool = True

@dataclass
class WMTConfig:
    elastic: ElasticConfig = field(default_factory=ElasticConfig)
    analysis: AnalysisConfig = field(default_factory=AnalysisConfig)
    report: ReportConfig = field(default_factory=ReportConfig)
    source: str = 'elastic'
    input_file: str = ''

def load_config(path: str = None) -> WMTConfig:
    cfg = WMTConfig()
    if path and Path(path).exists():
        with open(path, 'r') as f:
            d = yaml.safe_load(f) or {}
        if 'elastic' in d:
            for k,v in d['elastic'].items():
                if hasattr(cfg.elastic, k): setattr(cfg.elastic, k, v)
        if 'analysis' in d:
            for k,v in d['analysis'].items():
                if hasattr(cfg.analysis, k): setattr(cfg.analysis, k, v)
        if 'report' in d:
            for k,v in d['report'].items():
                if hasattr(cfg.report, k): setattr(cfg.report, k, v)
    return cfg
