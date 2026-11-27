"""Camera evidence for printed digits, colour regions, and cup instances."""
from __future__ import annotations

from dataclasses import dataclass
import re
import unicodedata

import cv2
import numpy as np

from recognition_intent import COLORS, Intent


@dataclass(frozen=True)
class Detection:
    label: str
    box: tuple[int, int, int, int]  # x0,y0,x1,y1
    score: float


def numeric_label(text: str) -> str | None:
    text = unicodedata.normalize('NFKC', text).strip()
    matched = re.fullmatch(r'(\d{1,2})(?:[Ff楼层])?', text, re.ASCII)
    return str(int(matched[1])) if matched else None


def color_labels(frame: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    h, s, v = [hsv[:, :, i] for i in range(3)]
    keys = list(COLORS)
    labels = np.full(h.shape, keys.index('gray'), np.uint8)
    chromatic = (s >= 55) & (v >= 50)
    ranges = {'red': ((0,10),(170,180)), 'orange': ((10,22),),
              'yellow': ((22,35),), 'green': ((35,85),), 'blue': ((85,130),),
              'purple': ((130,160),), 'pink': ((160,170),)}
    for name, intervals in ranges.items():
        mask = np.zeros(h.shape, bool)
        for low, high in intervals:
            mask |= (h >= low) & (h < high)
        labels[chromatic & mask] = keys.index(name)
    labels[(s < 55) & (v >= 190)] = keys.index('white')
    labels[v < 50] = keys.index('black')
    labels[chromatic & (h >= 8) & (h < 25) & (v < 155)] = keys.index('brown')
    return labels


def central_box(frame) -> tuple[int,int,int,int]:
    h,w = frame.shape[:2]
    return int(w*.34),int(h*.3),int(w*.66),int(h*.7)


def query_color(frame) -> list[Detection]:
    x0,y0,x1,y1 = central_box(frame)
    roi = frame[y0:y1,x0:x1]
    # Deep shadow cannot distinguish black material from absent illumination.
    if np.percentile(cv2.cvtColor(roi,cv2.COLOR_BGR2HSV)[:,:,2],90) < 25:
        return []
    labels = color_labels(roi)
    counts = np.bincount(labels.ravel(), minlength=len(COLORS))
    order = np.argsort(counts)[::-1]
    ratio = counts[order[0]]/labels.size
    margin = (counts[order[0]]-counts[order[1]])/labels.size
    if ratio < .7 or margin < .3:
        return []
    return [Detection(list(COLORS)[order[0]], (x0,y0,x1,y1),float(ratio))]


def find_color(frame, color: str) -> list[Detection]:
    if np.percentile(cv2.cvtColor(frame,cv2.COLOR_BGR2HSV)[:,:,2],90)<25:
        return []
    labels = color_labels(frame)
    mask = (labels == list(COLORS).index(color)).astype(np.uint8)*255
    mask = cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    count, regions, stats, _ = cv2.connectedComponentsWithStats(mask)
    found = []
    for i in range(1,count):
        x,y,w,h,area = map(int,stats[i])
        if area < frame.shape[0]*frame.shape[1]*.035 or min(w,h)<20:
            continue
        fill = area/(w*h)
        if fill < .6:
            continue
        found.append(Detection(color,(x,y,x+w,y+h),float(fill)))
    return sorted(found,key=lambda d:(d.box[2]-d.box[0])*(d.box[3]-d.box[1]),reverse=True)


def digit_regions(frame) -> list[tuple[int,int,int,int]]:
    """Separate glyphs from thin button rings; join adjacent digits before OCR.

    Joining prevents a label such as 16 being offered as an isolated target 6.
    This supplements text detection on high-contrast printed button labels.
    """
    gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
    _, mask=cv2.threshold(gray,0,255,cv2.THRESH_BINARY_INV|cv2.THRESH_OTSU)
    if np.count_nonzero(mask)>mask.size*.5:
        mask=255-mask
    count, _, stats, _=cv2.connectedComponentsWithStats(mask)
    regions=[]
    for i in range(1,count):
        x,y,w,h,area=map(int,stats[i])
        if (18<=h<=frame.shape[0]*.7 and .08<=w/h<=1.3 and area>=30
                and area/(w*h)>=.12):
            regions.append((x,y,x+w,y+h))
    regions.sort()
    merged=[]
    for box in regions:
        x0,y0,x1,y1=box
        for index,previous in enumerate(merged):
            px0,py0,px1,py1=previous
            height=max(y1-y0,py1-py0)
            if (0<=x0-px1<=height*.6 and abs((y0+y1)-(py0+py1))<height*.5
                    and .5<(y1-y0)/(py1-py0)<2):
                merged[index]=(px0,min(y0,py0),x1,max(y1,py1))
                break
        else:
            merged.append(box)
    return sorted(merged,key=lambda b:b[3]-b[1],reverse=True)[:12]


class VisionRecognizer:
    def __init__(self):
        from rapidocr import RapidOCR
        from ultralytics import YOLO
        self.ocr = RapidOCR(params={'EngineConfig.onnxruntime.intra_op_num_threads': 2,
                                   'EngineConfig.onnxruntime.inter_op_num_threads': 1})
        self.cups = YOLO('models/yolo11n-seg.pt')
        self.cup_ids = [i for i,name in self.cups.names.items() if name in {'cup','wine glass'}]
        self.last_details=[]

    def detect(self, frame, intent: Intent) -> list[Detection]:
        if intent.kind == 'query_color':
            return query_color(frame)
        if intent.kind == 'find_color':
            return find_color(frame,intent.target)
        if intent.kind == 'find_digit':
            output = self.ocr(frame,use_det=True,use_cls=True,use_rec=True)
            self.last_details=[(t,round(float(s),2)) for t,s in
                               zip(output.txts or (),output.scores or ())]
            found = []
            for text,score,points in zip(output.txts if output.txts is not None else (),
                                         output.scores if output.scores is not None else (),
                                         output.boxes if output.boxes is not None else ()):
                value = numeric_label(text)
                if value != intent.target or score < .75:
                    continue
                x0,y0 = points.min(axis=0)
                x1,y1 = points.max(axis=0)
                found.append(Detection(value,tuple(map(int,(x0,y0,x1,y1))),float(score)))
            if not found:
                for x0,y0,x1,y1 in digit_regions(frame):
                    pad=max(5,round((y1-y0)*.18))
                    crop=frame[max(0,y0-pad):min(frame.shape[0],y1+pad),
                               max(0,x0-pad):min(frame.shape[1],x1+pad)]
                    result=self.ocr(crop,use_det=False,use_cls=False,use_rec=True)
                    if result.txts and len(result.txts)==1:
                        value=numeric_label(result.txts[0])
                        if value==intent.target and result.scores[0]>=.85:
                            found.append(Detection(value,(x0,y0,x1,y1),float(result.scores[0])))
            return found
        if intent.kind == 'find_cup':
            output = self.cups.predict(frame,classes=self.cup_ids,conf=.55,imgsz=640,verbose=False)[0]
            if output.boxes is None:
                return []
            return [Detection(self.cups.names[int(c)],tuple(map(int,b)),float(s))
                    for b,s,c in zip(output.boxes.xyxy.cpu().numpy(),
                                     output.boxes.conf.cpu().numpy(),output.boxes.cls.cpu().numpy())]
        return []
