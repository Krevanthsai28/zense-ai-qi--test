from typing import List,Dict
from dataclasses import dataclass,field
from collections import defaultdict
import math,sys
sys.path.insert(0,r'C:\Users\loges\OneDrive\Desktop\Infra')
from wmt.models.trace_record import TraceRecord

@dataclass
class EndpointStats:
    endpoint:    str
    count:       int   = 0
    error_count: int   = 0
    p50_ms:      float = 0
    p75_ms:      float = 0
    p90_ms:      float = 0
    p95_ms:      float = 0
    p99_ms:      float = 0
    mean_ms:     float = 0
    min_ms:      float = 0
    max_ms:      float = 0
    tps_mean:    float = 0
    tps_peak:    float = 0
    error_rate:  float = 0

@dataclass
class DailyStat:
    date:        str
    count:       int
    tps_mean:    float
    tps_peak:    float

@dataclass
class TransactionModel:
    total_records:     int   = 0
    bot_records:       int   = 0
    error_records:     int   = 0
    observation_days:  int   = 0
    observation_secs:  float = 0
    overall_tps_mean:  float = 0
    overall_tps_peak:  float = 0
    peak_day_tps_mean: float = 0
    peak_day_tps_peak: float = 0
    peak_day_count:    int   = 0
    load_shape:        str   = 'UNKNOWN'
    endpoints:         List[EndpointStats] = field(default_factory=list)
    hourly_tps:        Dict[int,float]     = field(default_factory=dict)
    daily_stats:       List[DailyStat]     = field(default_factory=list)
    peak_hour:         int  = 0
    idle_hour:         int  = 0
    recommended_vu:    int  = 0

def percentile(data:list, pct:float) -> float:
    if not data: return 0.0
    s=sorted(data); k=(len(s)-1)*pct/100
    f,c=int(k),math.ceil(k)
    if f==c: return s[int(k)]
    return s[f]*(c-k)+s[c]*(k-f)

def detect_load_shape(hourly:Dict[int,float]) -> str:
    if not hourly: return 'UNKNOWN'
    vals=list(hourly.values())
    if not vals or sum(vals)==0: return 'UNKNOWN'
    mean_v=sum(vals)/len(vals)
    cv=(sum((v-mean_v)**2 for v in vals)/len(vals))**0.5/mean_v
    peak_v=max(vals)
    if cv<0.15: return 'FLAT'
    if peak_v>mean_v*2.5: return 'SPIKE'
    night=[hourly.get(h,0) for h in range(0,6)]
    morning=[hourly.get(h,0) for h in range(9,12)]
    evening=[hourly.get(h,0) for h in range(16,19)]
    if morning and evening and night:
        m=sum(morning)/len(morning); e=sum(evening)/len(evening); n=sum(night)/len(night)
        if m>n*3 and e>n*3: return 'DIURNAL'
    hours=sorted(hourly.keys())
    fh=[hourly[h] for h in hours[:len(hours)//2]]
    sh=[hourly[h] for h in hours[len(hours)//2:]]
    if fh and sh and sum(sh)/len(sh)>sum(fh)/len(fh)*1.3: return 'RAMP'
    return 'DIURNAL'

class TransactionEngine:
    def __init__(self, bot_filter:bool=True):
        self.bot_filter=bot_filter

    def run(self, records:List[TraceRecord]) -> TransactionModel:
        model=TransactionModel(total_records=len(records))
        if not records: return model
        filtered=[r for r in records if not r.quality.is_bot] if self.bot_filter else records
        model.bot_records=len(records)-len(filtered)
        model.error_records=sum(1 for r in filtered if r.is_error())
        if not filtered: return model
        ts_sorted=sorted(filtered,key=lambda r:r.timestamp)
        t_start=ts_sorted[0].timestamp.timestamp()
        t_end=ts_sorted[-1].timestamp.timestamp()
        model.observation_secs=max(1,t_end-t_start)
        model.observation_days=max(1,int(model.observation_secs/86400))
        daily_counts:Dict[str,int]=defaultdict(int)
        ep_durations:Dict[str,list]=defaultdict(list)
        ep_errors:Dict[str,int]=defaultdict(int)
        hourly_by_day:Dict[str,Dict[int,int]]=defaultdict(lambda:defaultdict(int))
        for r in filtered:
            day=r.timestamp.strftime('%Y-%m-%d')
            daily_counts[day]+=1
            ep_durations[r.endpoint].append(r.duration_ms)
            if r.is_error(): ep_errors[r.endpoint]+=1
            hourly_by_day[day][r.timestamp.hour]+=1
        peak_day=max(daily_counts,key=daily_counts.get)
        model.peak_day_count=daily_counts[peak_day]
        model.peak_day_tps_mean=round(model.peak_day_count/86400,4)
        peak_hour_count=max(hourly_by_day[peak_day].values()) if hourly_by_day[peak_day] else 0
        model.peak_day_tps_peak=round(peak_hour_count/3600,4)
        model.overall_tps_mean=round(len(filtered)/model.observation_secs,4)
        model.overall_tps_peak=model.peak_day_tps_peak
        hourly_agg:Dict[int,list]=defaultdict(list)
        for day,hours in hourly_by_day.items():
            for h,cnt in hours.items():
                hourly_agg[h].append(cnt/3600)
        model.hourly_tps={h:round(sum(v)/len(v),4) for h,v in hourly_agg.items()}
        if model.hourly_tps:
            model.peak_hour=max(model.hourly_tps,key=model.hourly_tps.get)
            model.idle_hour=min(model.hourly_tps,key=model.hourly_tps.get)
        model.load_shape=detect_load_shape(model.hourly_tps)
        all_durs=[r.duration_ms for r in filtered]
        mean_w=sum(all_durs)/len(all_durs)/1000 if all_durs else 1
        model.recommended_vu=max(1,round(model.peak_day_tps_peak * len(ep_durations) * mean_w))
        for ds in sorted(daily_counts.items()):
            d,cnt=ds
            pk=max(hourly_by_day[d].values()) if hourly_by_day[d] else 0
            model.daily_stats.append(DailyStat(date=d,count=cnt,tps_mean=round(cnt/86400,4),tps_peak=round(pk/3600,4)))
        for ep,durs in sorted(ep_durations.items(),key=lambda x:-len(x[1])):
            cnt=len(durs)
            model.endpoints.append(EndpointStats(
                endpoint=ep,count=cnt,
                error_count=ep_errors[ep],
                error_rate=round(ep_errors[ep]/cnt*100,2),
                mean_ms=round(sum(durs)/cnt,2),
                min_ms=round(min(durs),2),max_ms=round(max(durs),2),
                p50_ms=round(percentile(durs,50),2),
                p75_ms=round(percentile(durs,75),2),
                p90_ms=round(percentile(durs,90),2),
                p95_ms=round(percentile(durs,95),2),
                p99_ms=round(percentile(durs,99),2),
                tps_mean=round(cnt/model.observation_secs,4),
                tps_peak=round(cnt/model.observation_secs*model.peak_day_tps_peak/model.overall_tps_mean,4) if model.overall_tps_mean>0 else 0,
            ))
        return model
