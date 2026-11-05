import { Modal } from './UI'
import { useSpeech } from '../hooks/useSpeech'
import { useI18n } from '../i18n'
export function VoiceSettings({onClose,returnFocus}:{onClose:()=>void;returnFocus:HTMLElement|null}){
 const {t}=useI18n(),speech=useSpeech()
 return <Modal title={t('voice.settings')} onClose={onClose} returnFocus={returnFocus}>
  <p>{t('voice.modeHelp')}</p>
  <fieldset className="preference-options"><legend className="sr-only">{t('voice.settings')}</legend>
   <label><input type="radio" name="speech-mode" checked={speech.mode==='reader'} onChange={speech.disable}/><span>{t('voice.readerFirst')}</span></label>
   <label><input type="radio" name="speech-mode" checked={speech.mode==='ringo'} onChange={speech.activate}/><span>{t('voice.website')}</span></label>
  </fieldset>
  <button className="secondary-button" disabled={speech.mode==='reader'} onClick={speech.replay}>{t('voice.replay')}</button>
  <button className="secondary-button" onClick={onClose}>{t('common.close')}</button>
 </Modal>
}
