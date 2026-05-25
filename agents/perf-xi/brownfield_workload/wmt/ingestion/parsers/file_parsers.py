import csv,json,sys
from typing import List
from pathlib import Path
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from wmt.models.trace_record import TraceRecord,SourceType
from wmt.normalizer.normalizer import normalize_csv_row,normalize_elastic,normalize_access_log_line,SignalResolver

class CSVParser:
    def __init__(self, idle_timeout: int = 30):
        self.resolver = SignalResolver(idle_timeout)

    def parse(self, path: str) -> List[TraceRecord]:
        records = []
        print(f'[CSV] Parsing {path}')
        with open(path,'r',encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for i,row in enumerate(reader):
                rec = normalize_csv_row(row)
                if rec:
                    rec = self.resolver.resolve(rec)
                    records.append(rec)
                if (i+1) % 50000 == 0:
                    print(f'  Parsed {i+1:,} rows / {len(records):,} valid...')
        print(f'[CSV] Done — {len(records):,} valid records')
        return records

class JSONTraceParser:
    def __init__(self, idle_timeout: int = 30):
        self.resolver = SignalResolver(idle_timeout)

    def parse(self, path: str) -> List[TraceRecord]:
        records = []
        print(f'[JSON] Parsing {path}')
        try:
            import ijson
            with open(path,'rb') as f:
                for i,raw in enumerate(ijson.items(f,'item')):
                    rec = normalize_elastic(raw)
                    if rec:
                        rec.source_type = SourceType.JSON_TRACE
                        rec = self.resolver.resolve(rec)
                        records.append(rec)
                    if (i+1) % 50000 == 0:
                        print(f'  Parsed {i+1:,} / {len(records):,} valid...')
        except ImportError:
            print('[JSON] ijson not found, loading full file into memory...')
            with open(path,'r',encoding='utf-8') as f:
                data = json.load(f)
            for i,raw in enumerate(data):
                rec = normalize_elastic(raw)
                if rec:
                    rec.source_type = SourceType.JSON_TRACE
                    rec = self.resolver.resolve(rec)
                    records.append(rec)
        print(f'[JSON] Done — {len(records):,} valid records')
        return records

class NginxLogParser:
    def __init__(self, idle_timeout: int = 30):
        self.resolver = SignalResolver(idle_timeout)

    def parse(self, path: str) -> List[TraceRecord]:
        records = []
        print(f'[Nginx] Parsing {path}')
        with open(path,'r',encoding='utf-8',errors='ignore') as f:
            for i,line in enumerate(f):
                rec = normalize_access_log_line(line)
                if rec:
                    rec = self.resolver.resolve(rec)
                    records.append(rec)
                if (i+1) % 50000 == 0:
                    print(f'  Parsed {i+1:,} lines / {len(records):,} valid...')
        print(f'[Nginx] Done — {len(records):,} valid records')
        return records

def auto_parse(path: str, idle_timeout: int = 30) -> List[TraceRecord]:
    p = Path(path)
    ext = p.suffix.lower()
    name = p.name.lower()
    if ext == '.csv':
        return CSVParser(idle_timeout).parse(path)
    elif ext == '.json':
        return JSONTraceParser(idle_timeout).parse(path)
    elif ext == '.log' or 'access' in name or 'nginx' in name:
        return NginxLogParser(idle_timeout).parse(path)
    else:
        raise ValueError(f'Cannot detect format for: {path}. Use .csv, .json, or .log')
