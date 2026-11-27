import json
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from recognition_intent import (Intent, local_intent, number, route_intent, validate_intent,
                                looks_like_request, speech_grammar)
from recognition_session import RecognitionSession
from recognition_vision import Detection, find_color, numeric_label, query_color


class IntentTests(unittest.TestCase):
    def test_unrelated_speech_does_not_interrupt_a_visual_task(self):
        for text in ['本来就烧的温暖幸福','人们中了这个','[unk]','我','楼','层']:
            self.assertFalse(looks_like_request(text))
        for text in ['我想去七楼','白色的衬衫在哪里','这是什么颜色','帮我找水杯','取消','六']:
            self.assertTrue(looks_like_request(text))
        grammar=json.loads(speech_grammar())
        self.assertIn('我 想 要 到 第 七 层',grammar)
        self.assertIn('帮 我 找 蓝色',grammar)
    def test_floor_paraphrases_and_spaced_asr(self):
        for text,target in [('我想去两楼','2'),('我 想 要 到 第 7 层','7'),
                            ('帮我找下第六层','6'),('我想去十二楼','12'),('找数字16','16')]:
            self.assertEqual(local_intent(text),Intent('find_digit',target))

    def test_ambiguous_and_unsupported_floors_are_not_guessed(self):
        for text in ['我想去几楼','去地下二楼','去一百楼','去100楼','六楼还是七楼',
                     '不是六楼','去负一层']:
            self.assertEqual(local_intent(text),Intent('clarify'),text)
        self.assertIsNone(number('零十'))
        self.assertEqual(number('二十六'),'26')

    def test_color_query_and_color_search_are_distinct(self):
        self.assertEqual(local_intent('白色的衬衫在哪里'),Intent('find_color','white'))
        self.assertEqual(local_intent('帮我找一下蓝色袜子'),Intent('find_color','blue'))
        self.assertEqual(local_intent('这件衣服是什么颜色的'),Intent('query_color'))
        self.assertEqual(local_intent('这两只袜子是不是一双'),Intent('clarify'))
        self.assertEqual(local_intent('帮我找水杯'),Intent('find_cup'))
        self.assertEqual(local_intent('不要找了'),Intent('stop'))

    def test_model_cannot_invent_visual_result_or_unsupported_target(self):
        for data in [{'kind':'find_digit','target':'100'}, {'kind':'find_digit','target':6},
                     {'kind':'find_color','target':'silver'}, {'kind':'query_color','target':'red'},
                     {'kind':'find_cup','target':None,'reply':'已经找到水杯'}]:
            with self.assertRaises(ValueError):
                validate_intent(data)

    def model_response(self, data):
        session = Mock()
        session.post.return_value.status_code = 200
        session.post.return_value.json.return_value = {'choices':[{'message':{'content':json.dumps(data)}}]}
        return session

    def test_school_request_contains_only_text_and_validated_intent(self):
        session = self.model_response({'kind':'find_digit','target':'7'})
        with patch('recognition_intent.requests.Session',return_value=session):
            result=route_intent('我想去七楼','dummy-test-key','https://example.test/v1','test-model')
        self.assertEqual(result,Intent('find_digit','7'))
        sent=session.post.call_args.kwargs
        self.assertEqual(sent['json']['messages'][-1]['content'],'我想去七楼')
        self.assertEqual(sent['headers']['Authorization'],'Bearer dummy-test-key')
        self.assertFalse(session.trust_env)
        self.assertNotIn('image',json.dumps(sent['json']))

    def test_model_cannot_guess_floor_not_in_user_request(self):
        session=self.model_response({'kind':'find_digit','target':'6'})
        with patch('recognition_intent.requests.Session',return_value=session):
            self.assertEqual(route_intent('我想去七楼','dummy','https://example.test','test'),Intent('clarify'))

    def test_school_failure_is_reported_without_silent_local_fallback(self):
        session=Mock()
        session.post.return_value.status_code=401
        with patch('recognition_intent.requests.Session',return_value=session):
            with self.assertRaisesRegex(RuntimeError,'401'):
                route_intent('我想去六楼','dummy','https://example.test','test')
        with patch('recognition_intent.requests.Session') as session:
            self.assertEqual(route_intent('我想去几楼','dummy','https://example.test','test'),Intent('clarify'))
            self.assertEqual(route_intent('停止寻找','','',''),Intent('stop'))
            session.assert_not_called()


class ColorTests(unittest.TestCase):
    def test_red_blue_yellow_and_white(self):
        for bgr,label in [((0,0,230),'red'),((230,0,0),'blue'),((0,230,230),'yellow'),((240,240,240),'white')]:
            image=np.full((200,300,3),bgr,np.uint8)
            self.assertEqual(query_color(image)[0].label,label)

    def test_mixed_colors_and_dark_frame_are_uncertain(self):
        image=np.zeros((200,300,3),np.uint8)
        self.assertEqual(query_color(image),[])
        self.assertEqual(find_color(image,'black'),[])
        image[:,:150]=(0,0,255)
        image[:,150:]=(255,0,0)
        self.assertEqual(query_color(image),[])

    def test_color_location_is_visual_evidence_not_clothing_class(self):
        image=np.full((400,600,3),120,np.uint8)
        image[100:300,30:210]=(255,0,0)
        detected=find_color(image,'blue')
        self.assertEqual(len(detected),1)
        self.assertLess(detected[0].box[0],60)
        self.assertEqual(find_color(image,'red'),[])


class SessionTests(unittest.TestCase):
    def session(self,intent):
        state=RecognitionSession()
        state.connected=True
        state.camera_at=0
        rev=state.begin()
        event=state.apply(rev,intent,0)
        self.assertTrue(event.arm)
        state.arm(rev,0)
        return state,rev

    def test_exact_digit_match(self):
        for label,expected in [('6','6'),('16','16'),('７','7'),('7F','7'),('B1',None),('6 7',None),('A6',None)]:
            self.assertEqual(numeric_label(label),expected)

    def test_wrong_label_cannot_be_announced_as_requested_floor(self):
        state,rev=self.session(Intent('find_digit','6'))
        for t in (.1,.5,.9):
            self.assertIsNone(state.observe(rev,[Detection('16',(0,0,100,100),1)],(600,800,3),t))
        self.assertEqual(state.status,'SEARCHING')

    def test_success_after_stable_evidence_once_with_screen_location(self):
        for intent,label in [(Intent('find_digit','6'),'6'),(Intent('find_color','blue'),'blue'),
                             (Intent('query_color'),'red'),(Intent('find_cup'),'wine glass')]:
            state,rev=self.session(intent)
            detection=Detection(label,(10,10,100,100),.99)
            self.assertIsNone(state.observe(rev,[detection],(600,800,3),.1))
            self.assertIsNone(state.observe(rev,[detection],(600,800,3),.5))
            result=state.observe(rev,[detection],(600,800,3),.9)
            self.assertIsNotNone(result)
            self.assertNotIn('按',result.text)
            self.assertNotIn('抓',result.text)
            self.assertIsNone(state.observe(rev,[detection],(600,800,3),1.2))

    def test_switch_stop_disconnect_and_stale_ack_invalidate_old_evidence(self):
        state,rev=self.session(Intent('find_digit','6'))
        new=state.begin()
        self.assertIsNone(state.observe(rev,[Detection('6',(0,0,50,50),1)],(600,800,3),1))
        state.arm(rev,1)
        self.assertEqual(state.status,'UNDERSTANDING')
        state.apply(new,Intent('stop'),1)
        self.assertEqual(state.status,'IDLE')
        state.disconnect()
        self.assertFalse(state.connected)

    def test_nonmatching_boxes_duplicate_digits_and_camera_loss_do_not_confirm(self):
        state,rev=self.session(Intent('find_digit','6'))
        first=Detection('6',(0,0,50,50),.99)
        second=Detection('6',(100,100,150,150),.99)
        for t in [.1,.5,.9]:
            self.assertIsNone(state.observe(rev,[first,second],(600,800,3),t))
        state.observe(rev,[first],(600,800,3),1)
        state.observe(rev,[],(600,800,3),3,False)
        self.assertIsNone(state.observe(rev,[first],(600,800,3),3.1))
        event=state.observe(rev,[],(600,800,3),26,False)
        self.assertIn('无法确认',event.text)


@unittest.skipUnless(importlib.util.find_spec('rapidocr') and Path('C:/Windows/Fonts/arialbd.ttf').exists(),
                     'Optional OCR integration needs RapidOCR and the Windows card font')
class OCRIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from rapidocr import RapidOCR
        from recognition_vision import VisionRecognizer
        cls.vision=object.__new__(VisionRecognizer)
        cls.vision.ocr=RapidOCR(params={'EngineConfig.onnxruntime.intra_op_num_threads':2,
                                      'EngineConfig.onnxruntime.inter_op_num_threads':1})

    def test_two_printed_button_rings_are_read_as_separate_floor_targets(self):
        from make_recognition_cards import make_cards
        with tempfile.TemporaryDirectory() as folder:
            path=make_cards(Path(folder))/'floors-6-7.png'
            image=cv2.imdecode(np.fromfile(path,np.uint8),cv2.IMREAD_COLOR)
            for digit in ('6','7'):
                detections=self.vision.detect(image,Intent('find_digit',digit))
                self.assertEqual(len(detections),1)
                self.assertEqual(detections[0].label,digit)

    def test_six_inside_sixteen_does_not_count_as_floor_six(self):
        image=np.full((400,600,3),255,np.uint8)
        cv2.putText(image,'16',(100,280),cv2.FONT_HERSHEY_SIMPLEX,6,(0,0,0),12,cv2.LINE_AA)
        self.assertEqual(self.vision.detect(image,Intent('find_digit','6')),[])


if __name__=='__main__':
    unittest.main()
