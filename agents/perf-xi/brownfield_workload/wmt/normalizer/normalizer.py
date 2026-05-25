from datetime import datetime,timezone
from typing import Optional,Dict
from collections import defaultdict
import re,sys,uuid
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from wmt.models.trace_record import TraceRecord,SourceType,SignalType,QualityFlags

BOT_UA_PATTERNS=['bot','crawler','spider','curl','wget','python-requests',
    'prometheus','datadog','uptimerobot','site24x7','pingdom','nagios','zabbix','statuscake']
HEALTH_ENDPOINTS=['/health','/ping','/status','/metrics','/actuator','/favicon.ico']

def is_bot(ua:Optional[str], endpoint:str) -> bool:
    if ua and any(p in ua.lower() for p in BOT_UA_PATTERNS): return True
    return any(endpoint.lower().endswith(h) for h in HEALTH_ENDPOINTS)

def parse_timestamp(ts:str) -> datetime:
    ts=ts.rstrip('Z').replace(' ','T')
    for fmt in ('%Y-%m-%dT%H:%M:%S.%f','%Y-%m-%dT%H:%M:%S','%Y-%m-%d %H:%M:%S'):
        try:
            dt=datetime.strptime(ts,fmt)
            return dt.replace(tzinfo=timezone.utc)
        except: pass
    return datetime.now(timezone.utc)

def _get(doc:dict, *keys) -> Optional[str]:
    for k in keys:
        v=doc.get(k)
        if v is not None and v != '': return v
    return None

def normalize_elastic(raw:dict) -> Optional[TraceRecord]:
    try:
        ts_str = _get(raw,'@timestamp')
        if not ts_str: return None
        ts     = parse_timestamp(ts_str)
        name   = _get(raw,'transaction.name','http.url.path')
        if not name: return None
        dur_us = raw.get('transaction.duration.us',0)
        dur_ms = float(dur_us)/1000.0
        if dur_ms <= 0: return None
        status = int(raw.get('http.response.status_code',200))
        sess   = _get(raw,'transaction.session.id')
        uid    = _get(raw,'user.id')
        ip     = _get(raw,'client.ip')
        ua     = _get(raw,'user_agent.original')
        meth   = _get(raw,'http.request.method')
        pay    = raw.get('http.request.body.bytes') or None
        q = QualityFlags(
            has_session_signal=bool(sess),
            has_user_signal=bool(uid),
            is_bot=is_bot(ua, name),
        )
        return TraceRecord(
            timestamp=ts, endpoint=name, duration_ms=dur_ms,
            status_code=status, source_type=SourceType.ELASTIC_APM,
            session_id=sess, user_id=uid, ip_address=ip,
            user_agent=ua, method=meth, payload_bytes=pay, quality=q
        )
    except Exception as e:
        return None

def normalize_csv_row(row:dict) -> Optional[TraceRecord]:
    try:
        ts   = parse_timestamp(row.get('timestamp',''))
        name = row.get('transaction_name') or row.get('endpoint','')
        dur  = float(row.get('duration_ms',0))
        st   = int(row.get('status_code',200))
        sess = row.get('session_id') or None
        uid  = row.get('user_id') or None
        ip   = row.get('ip_address') or None
        ua   = row.get('user_agent') or None
        if not name or dur <= 0: return None
        q = QualityFlags(has_session_signal=bool(sess),has_user_signal=bool(uid),is_bot=is_bot(ua,name))
        return TraceRecord(
            timestamp=ts, endpoint=name, duration_ms=dur,
            status_code=st, source_type=SourceType.CSV,
            session_id=sess, user_id=uid, ip_address=ip,
            user_agent=ua, quality=q
        )
    except: return None

def normalize_access_log_line(line:str) -> Optional[TraceRecord]:
    pattern=r'(\S+) - (\S+) \[(.+?)\] "(\S+) (\S+) HTTP/\S+" (\d+) (\d+) ".*?" "(.+?)" (\S+)ms'
    m=re.match(pattern,line.strip())
    if not m: return None
    try:
        ip,uid,ts_str,meth,path,st,sz,ua,dur=m.groups()
        ts=parse_timestamp(ts_str)
        uid=None if uid=='-' else uid
        q=QualityFlags(has_user_signal=bool(uid),is_bot=is_bot(ua,path))
        return TraceRecord(
            timestamp=ts, endpoint=f'{meth} {path}',
            duration_ms=float(dur), status_code=int(st),
            source_type=SourceType.ACCESS_LOG,
            user_id=uid, ip_address=ip, user_agent=ua,
            method=meth, payload_bytes=int(sz) if sz!='0' else None,
            quality=q
        )
    except: return None

class SignalResolver:
    def __init__(self, idle_timeout_minutes:int=30):
        self.idle_ms=idle_timeout_minutes*60*1000
        self._ip_sessions:Dict[str,dict]={}

    def resolve(self, rec:TraceRecord) -> TraceRecord:
        if rec.session_id:
            rec.resolved_session_id=rec.session_id
            rec.signal_used=SignalType.SESSION_ID
        elif rec.user_id:
            rec.resolved_session_id=f'usr_{rec.user_id}'
            rec.signal_used=SignalType.USER_ID
        elif rec.ip_address:
            rec.resolved_session_id=self._ip_window(rec)
            rec.signal_used=SignalType.IP_WINDOW
        else:
            rec.resolved_session_id=None
            rec.signal_used=SignalType.NONE
        return rec

    def _ip_window(self, rec:TraceRecord) -> str:
        ip=rec.ip_address
        now=rec.timestamp.timestamp()*1000
        if ip in self._ip_sessions:
            sess=self._ip_sessions[ip]
            if now-sess['last_ms']<=self.idle_ms:
                sess['last_ms']=now
                return sess['id']
        sid=f'ip_{str(uuid.uuid4())[:8]}'
        self._ip_sessions[ip]={'id':sid,'last_ms':now}
        return sid
