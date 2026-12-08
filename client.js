/**
 * dsh-offwork-countdown — Client half.
 *
 * 侧边栏底部（「设置」旁）的上下班倒计时按钮，支持：
 *  - 36x36 时钟按钮 + 右侧 HH:MM:SS 剩余时间角标（下班后显示绿勾「已下班」）；
 *    悬停显示常驻提示，鼠标移开才隐藏；点击按钮或角标打开状态卡片：
 *    未到点显示倒计时进度卡片，下班后显示「已下班 / 今天辛苦了。」庆祝卡片，共用同一组件；
 *  - 状态卡片右上角齿轮打开设置面板，动态设置上班时间与下班时间（24 小时制，
 *    小时 0-23、分钟 0-59；上班时间必须早于下班时间），配置保存在浏览器 localStorage；
 *  - 三个时段：上班前显示「距离上班」与「上班时间」，工作中显示「距离下班」与
 *    「下班时间」，下班后显示庆祝卡片；跨过下班时刻自动弹出（每天都会提醒）；
 *  - 5 种程序化合成的提示音（无需外部音频文件），可动态选择、试听，到点自动播放 10 秒。
 *
 * 说明：定时器与音效在组件 useEffect / apply 的 effect 清理函数中停止；
 * React 不会自动清理定时器，这里都是显式清理。
 */
window.__ModuleLoader__.load({
  id: 'dsh-offwork-countdown',
  factory(require) {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    /** 本插件自有的 locale 命名空间。 */
    const LOCALE_NS = 'dsh-offwork-countdown'
    const STORAGE_KEY = 'dsh-offwork-countdown:config'
    const FIRED_KEY = 'dsh-offwork-countdown:fired'
    const DEFAULT_CONFIG = {
      // 上班时间 09:00、下班时间 18:00；上班必须早于下班。
      workHour: 9, workMinute: 0,
      hour: 18, minute: 0,
      soundId: 'chime', soundOn: true, volume: 0.7,
    }

    // DSH 的 --dsw-alias-brand-primary 实际解析为 ink（浅色近黑、深色近白），
    // 不是彩色强调色；这里用明确的品牌蓝字面量，避免 token 语义错用。
    const BRAND_BLUE = '#4176e6'
    const GREEN = 'var(--dsw-alias-state-success-primary, #1f9d70)'
    const SOUND_IDS = ['chime', 'piano', 'xylophone', 'waves', 'chord']

    /** 仅供屏幕阅读器读取的隐藏样式。 */
    const SR_ONLY = {
      position: 'absolute', width: 1, height: 1, padding: 0, margin: -1,
      overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
    }

    // 侧边栏底部按钮样式，与主程序自带按钮（设置等）保持一致。
    const CSS = [
      // 角标移到时钟按钮右侧；wrapper 用 inline-flex，不占用侧栏上方空间。
      '.docw-wrap{position:relative;display:inline-flex;align-items:center;gap:4px}',
      '.docw-trigger{box-sizing:border-box;display:grid;place-items:center;width:36px;height:36px;padding:0;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;flex:none}',
      '.docw-trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.docw-trigger:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.docw-badge{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:18px;min-width:46px;padding:0 5px;border:0;border-radius:9px;background:var(--dsw-alias-state-success-primary,#1f9d70);color:#fff;font:600 10px/18px var(--dsw-font-family,system-ui);white-space:nowrap;cursor:pointer;flex:none}',
      // 到点样式对齐目标图：透明底、绿色描边勾圈 + 绿色粗体「已下班」。
      '.docw-badge-off{background:transparent;border:0;padding:0;height:22px;gap:5px;color:var(--dsw-alias-state-success-primary,#1f9d70);font:700 13px/22px var(--dsw-font-family,system-ui)}',
      '.docw-badge-off svg{width:15px;height:15px}',
      // 侧栏折叠时横向空间不足，隐藏角标（悬停提示仍显示完整剩余时间），避免溢出裁剪。
      '.docw-wrap[data-wide="false"] .docw-badge{display:none}',
      // 悬停提示由 React state 控制显隐，鼠标移开才隐藏；不再使用 native title（每秒重建会闪）。
      // 定位用 fixed + 实测坐标：侧栏底部容器通常 overflow:hidden，absolute 定位会被裁掉右侧。
      // 类名写两遍提高优先级：宿主 .overlayLayer > * 会给子节点 pointer-events:auto。
      '.docw-tip.docw-tip{position:fixed;z-index:1350;box-sizing:border-box;max-width:min(70vw,420px);max-height:calc(100vh - 16px);overflow:auto;padding:6px 10px;border-radius:6px;background:var(--dsw-alias-tooltip-bg,#1f1f21);color:var(--dsw-alias-tooltip-label,#fff);box-shadow:0 6px 20px rgba(0,0,0,0.28);outline:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,0.10));font:500 12px/1.45 var(--dsw-font-family,system-ui);white-space:normal;word-break:break-word;pointer-events:none}',
    ].join('')
    const STYLE_ID = 'dsh-offwork-countdown/countdown.css'
    function ensureStyle() {
      if (typeof document === 'undefined') return
      if (document.querySelector(`style[data-plugin-css=${JSON.stringify(STYLE_ID)}]`) !== null) return
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-offwork-countdown'
      tag.dataset.pluginCss = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    const zh = {
      'meta.title': '上下班倒计时',
      'meta.description': '在侧边栏底部「设置」旁显示时钟按钮与右侧 HH:MM:SS 倒计时角标，悬停常驻提示、点击弹出状态卡片；可动态设置 24 小时制上班与下班时间（上班早于下班），上班前显示「距离上班」，下班后弹出「今天辛苦了」提醒卡片并播放 10 秒可自选提示音。',
      'countdown.label': '距离下班还有',
      'countdown.toWork': '距离上班还有',
      'countdown.celebrate': '🎉 下班快乐，祝你有个愉快的夜晚！',
      'countdown.target': '下班时间 {time}',
      'countdown.workTarget': '上班时间 {time}',
      'countdown.hours': '小时',
      'countdown.minutes': '分',
      'countdown.seconds': '秒',
      'settings.open': '设置上下班时间与提醒音效',
      'settings.title': '上下班提醒设置',
      'settings.workHour': '上班小时（0-23）',
      'settings.workMinute': '上班分钟（0-59）',
      'settings.hour': '下班小时（0-23）',
      'settings.minute': '下班分钟（0-59）',
      'settings.order': '上班时间',
      'settings.orderHint': '下班时间',
      'badge.off': '已下班',
      'settings.sound': '提醒音效',
      'settings.soundOn': '到点播放音效（10 秒）',
      'settings.test': '试听',
      'settings.testing': '播放中…',
      'settings.stop': '停止',
      'settings.save': '保存',
      'settings.cancel': '取消',
      'settings.saved': '已保存，上下班时间已更新',
      'settings.invalid': '请输入有效时间：小时 0-23，分钟 0-59，且上班早于下班',
      'settings.invalidOrder': '上班时间必须早于下班时间',
      'sound.chime': '清脆风铃',
      'sound.piano': '柔和钢琴',
      'sound.xylophone': '欢快木琴',
      'sound.waves': '轻松海浪',
      'sound.chord': '梦幻和弦',
      'card.title': '距离下班',
      'card.toWork': '距离上班',
      'card.target': '下班时间 {time}',
      'card.workTarget': '上班时间 {time}',
      'card.progress': '{percent}%',
      'card.settings': '设置上下班时间',
      'card.close': '关闭',
      'popup.title': '已下班',
      'popup.message': '今天辛苦了。',
      'popup.next': '下班时间 {time}',
      'popup.progress': '100%',
      'popup.done': '知道啦',
      'popup.play': '播放音效',
      'popup.close': '关闭提醒',
      'popup.soundBlocked': '浏览器阻止了自动播放，点「播放音效」即可开启。',
    }

    const en = {
      'meta.title': 'Work / off-work countdown',
      'meta.description': 'A clock button with a right-side HH:MM:SS badge beside Settings at the sidebar foot; hover for a persistent tooltip, click for a status card, configure 24-hour work start and off-work times (start must be earlier), show "time until work" before start, and get a celebration card with a 10-second chime chosen from five sounds.',
      'countdown.label': 'Time until off work',
      'countdown.toWork': 'Time until work',
      'countdown.celebrate': '🎉 Happy off-work time!',
      'countdown.target': 'Off work at {time}',
      'countdown.workTarget': 'Work starts at {time}',
      'countdown.hours': 'h',
      'countdown.minutes': 'm',
      'countdown.seconds': 's',
      'settings.open': 'Set work / off-work times and sound',
      'settings.title': 'Work reminder settings',
      'settings.workHour': 'Work start hour (0-23)',
      'settings.workMinute': 'Work start minute (0-59)',
      'settings.hour': 'Off-work hour (0-23)',
      'settings.minute': 'Off-work minute (0-59)',
      'settings.order': 'Work start time',
      'settings.orderHint': 'Off-work time',
      'badge.off': 'Off work',
      'settings.sound': 'Reminder sound',
      'settings.soundOn': 'Play sound for 10 seconds',
      'settings.test': 'Preview',
      'settings.testing': 'Playing…',
      'settings.stop': 'Stop',
      'settings.save': 'Save',
      'settings.cancel': 'Cancel',
      'settings.saved': 'Saved — work / off-work times updated',
      'settings.invalid': 'Enter valid times: hour 0-23, minute 0-59, work start earlier than off work',
      'settings.invalidOrder': 'Work start must be earlier than off-work time',
      'sound.chime': 'Crystal chime',
      'sound.piano': 'Soft piano',
      'sound.xylophone': 'Happy xylophone',
      'sound.waves': 'Gentle waves',
      'sound.chord': 'Dreamy chord',
      'card.title': 'Time until off work',
      'card.toWork': 'Time until work',
      'card.target': 'Off work at {time}',
      'card.workTarget': 'Work starts at {time}',
      'card.progress': '{percent}%',
      'card.settings': 'Set work / off-work times',
      'card.close': 'Close',
      'popup.title': 'Work is over',
      'popup.message': 'Good work today.',
      'popup.next': 'Off work at {time}',
      'popup.progress': '100%',
      'popup.done': 'Got it',
      'popup.play': 'Play sound',
      'popup.close': 'Close reminder',
      'popup.soundBlocked': 'Auto-play was blocked. Click "Play sound" to enable it.',
    }

    /** 带 {var} 插值的本地化文本。 */
    function fmt(t, key, vars) {
      let text = t(key)
      if (vars) {
        for (const k of Object.keys(vars)) {
          text = String(text).split('{' + k + '}').join(String(vars[k]))
        }
      }
      return text
    }

    const two = (n) => String(n).padStart(2, '0')

    /** 读取配置，任何异常都回落到默认值。 */
    function readJSON(key) {
      try {
        const raw = window.localStorage.getItem(key)
        return raw ? JSON.parse(raw) : null
      } catch (_) {
        return null
      }
    }

    function writeJSON(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch (_) {
        // 隐私模式或存储不可用时，配置只在本次会话内有效。
      }
    }

    /** 上班时间必须严格早于下班时间（同一天内，按分钟数比较）。 */
    function validOrder(workHour, workMinute, hour, minute) {
      return (workHour * 60 + workMinute) < (hour * 60 + minute)
    }

    function loadConfig() {
      const saved = readJSON(STORAGE_KEY)
      if (!saved || typeof saved !== 'object') return { ...DEFAULT_CONFIG }
      // Number(null) / Number('') 会得到 0 并通过校验，手工改过 localStorage 时会静默变成 00:00；
      // 这里先挡掉空值，缺字段回落到默认。
      const validNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
      const wh = validNum(saved.workHour) ? Number(saved.workHour) : NaN
      const wm = validNum(saved.workMinute) ? Number(saved.workMinute) : NaN
      const hour = validNum(saved.hour) ? Number(saved.hour) : NaN
      const minute = validNum(saved.minute) ? Number(saved.minute) : NaN
      const workHourOk = Number.isInteger(wh) && wh >= 0 && wh <= 23
      const workMinuteOk = Number.isInteger(wm) && wm >= 0 && wm <= 59
      const hourOk = Number.isInteger(hour) && hour >= 0 && hour <= 23
      const minuteOk = Number.isInteger(minute) && minute >= 0 && minute <= 59
      const soundId = SOUND_IDS.includes(saved.soundId) ? saved.soundId : DEFAULT_CONFIG.soundId
      const soundOn = saved.soundOn !== false
      const volume = typeof saved.volume === 'number' && saved.volume > 0 && saved.volume <= 1
        ? saved.volume : DEFAULT_CONFIG.volume

      // 下班 00:00（午夜）会让「上班 < 下班」无解，视为非法并整对回落到默认。
      const workHour = workHourOk ? wh : DEFAULT_CONFIG.workHour
      const workMinute = workMinuteOk ? wm : DEFAULT_CONFIG.workMinute
      const midnightOff = hourOk && minuteOk && hour === 0 && minute === 0
      const offHour = hourOk && !midnightOff ? hour : DEFAULT_CONFIG.hour
      const offMinute = minuteOk && !midnightOff ? minute : DEFAULT_CONFIG.minute
      if (validOrder(workHour, workMinute, offHour, offMinute)) {
        return { workHour, workMinute, hour: offHour, minute: offMinute, soundId, soundOn, volume }
      }
      return { ...DEFAULT_CONFIG, soundId, soundOn, volume }
    }

    /**
     * 计算距离当天设定时刻的剩余毫秒数；已过则返回 0。
     * @param nowMs 当前时间戳（毫秒）
     * @param hour 目标小时 0-23，默认 18
     * @param minute 目标分钟 0-59，默认 0
     * @param nextDay 目标时刻是否按次日计算（兼容 00:00 这类「当天已过」的目标）
     */
    function remainingMs(nowMs, hour = 18, minute = 0, nextDay = false) {
      const date = new Date(nowMs)
      date.setHours(hour, minute, 0, 0)
      if (nextDay) date.setDate(date.getDate() + 1)
      const diff = date.getTime() - nowMs
      return diff > 0 ? diff : 0
    }

    /**
     * 三段式时间状态：上班前 / 工作中 / 已下班。
     * @returns {{phase:'beforeWork'|'working'|'off', left:number, targetHour:number, targetMinute:number}}
     *   left 为到当前阶段目标时刻的剩余毫秒（已下班为 0）；
     *   targetHour/targetMinute 是这一阶段要显示的时刻（上班前=上班时间，其余=下班时间）。
     */
    function phaseInfo(nowMs, cfg) {
      const workAt = new Date(nowMs)
      workAt.setHours(cfg.workHour, cfg.workMinute, 0, 0)
      const offAt = new Date(nowMs)
      offAt.setHours(cfg.hour, cfg.minute, 0, 0)
      if (nowMs < workAt.getTime()) {
        return { phase: 'beforeWork', left: workAt.getTime() - nowMs, targetHour: cfg.workHour, targetMinute: cfg.workMinute }
      }
      if (nowMs < offAt.getTime()) {
        return { phase: 'working', left: offAt.getTime() - nowMs, targetHour: cfg.hour, targetMinute: cfg.minute }
      }
      return { phase: 'off', left: 0, targetHour: cfg.hour, targetMinute: cfg.minute }
    }

    /**
     * 状态卡片进度百分比：以「上班时间」为起点、「下班时间 − 上班时间」为总长。
     * 上班前与上班时刻为 0%，工作中线性增长，下班时刻起 100%。
     * validOrder 保证下班严格晚于上班，span 恒为正（这里仍兜一层保护）。
     * @returns {number} 0-100 的整数
     */
    function progressPercent(nowMs, cfg) {
      const info = phaseInfo(nowMs, cfg)
      if (info.phase === 'off') return 100
      if (info.phase === 'beforeWork') return 0
      const workAt = new Date(nowMs)
      workAt.setHours(cfg.workHour, cfg.workMinute, 0, 0)
      const offAt = new Date(nowMs)
      offAt.setHours(cfg.hour, cfg.minute, 0, 0)
      const span = Math.max(offAt.getTime() - workAt.getTime(), 1)
      return Math.max(0, Math.min(99, Math.round((nowMs - workAt.getTime()) / span * 100)))
    }

    /** 把毫秒拆成时/分/秒。 */
    function splitTime(ms) {
      const total = Math.floor(ms / 1000)
      return {
        hours: Math.floor(total / 3600),
        minutes: Math.floor((total % 3600) / 60),
        seconds: total % 60,
      }
    }

    function dayKey(nowMs) {
      const d = new Date(nowMs)
      return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
    }

    /**
     * 去重键 = 自然日 + 当日生效的下班时刻。
     * 改为当天更晚的时刻可以再次提醒；同一时刻不会重复弹框。
     */
    function firedKey(nowMs, hour, minute) {
      return `${dayKey(nowMs)}:${two(hour)}:${two(minute)}`
    }

    // ---------------------------------------------------------------- 音效合成
    // 5 种音效全部由 Web Audio API 实时合成，无需二进制资源，授权与打包无负担。
    function tone(ac, out, freq, at, dur, type, peak) {
      const osc = ac.createOscillator()
      const gain = ac.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, at)
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
      osc.connect(gain)
      gain.connect(out)
      osc.start(at)
      osc.stop(at + dur + 0.05)
    }

    function waveNoise(ac, out, at, end) {
      const length = Math.ceil((end - at + 0.2) * ac.sampleRate)
      const buffer = ac.createBuffer(1, length, ac.sampleRate)
      const data = buffer.getChannelData(0)
      let last = 0
      for (let i = 0; i < length; i++) {
        // 简单的一阶低通，让噪声更柔和。
        last = (last + (Math.random() * 2 - 1) * 0.08) * 0.98
        data[i] = last
      }
      const src = ac.createBufferSource()
      src.buffer = buffer
      const filter = ac.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 520
      const swell = ac.createGain()
      swell.gain.setValueAtTime(0.0001, at)
      swell.gain.linearRampToValueAtTime(0.85, at + 1.5)
      swell.gain.setValueAtTime(0.85, end - 1.5)
      swell.gain.linearRampToValueAtTime(0.0001, end)
      const lfo = ac.createOscillator()
      lfo.frequency.value = 0.16
      const lfoGain = ac.createGain()
      lfoGain.gain.value = 0.25
      lfo.connect(lfoGain)
      lfoGain.connect(swell.gain)
      src.connect(filter)
      filter.connect(swell)
      swell.connect(out)
      src.start(at)
      src.stop(end + 0.1)
      lfo.start(at)
      lfo.stop(end + 0.1)
    }

    const SOUND_BUILDERS = {
      // 清脆风铃：正弦琶音 + 高八度泛音，轻盈通透。
      chime(ac, out, from, to) {
        const notes = [523.25, 659.25, 783.99, 1046.5]
        for (let base = from; base < to; base += 1.5) {
          notes.forEach((f, i) => {
            const at = base + i * 0.13
            if (at >= to) return
            tone(ac, out, f, at, 0.7, 'sine', 0.2)
            tone(ac, out, f * 2, at, 0.35, 'sine', 0.05)
          })
        }
      },
      // 柔和钢琴：三角波叠加基频与泛音，衰减更长。
      piano(ac, out, from, to) {
        const notes = [261.63, 329.63, 392.0, 523.25]
        for (let base = from; base < to; base += 2.0) {
          notes.forEach((f, i) => {
            const at = base + i * 0.22
            if (at >= to) return
            tone(ac, out, f, at, 1.5, 'triangle', 0.16)
            tone(ac, out, f * 2, at, 0.8, 'sine', 0.04)
          })
        }
      },
      // 欢快木琴：短促方波/三角波打击，节奏轻快。
      xylophone(ac, out, from, to) {
        const notes = [523.25, 659.25, 783.99, 987.77, 783.99, 659.25]
        for (let base = from, i = 0; base < to; base += 0.8, i++) {
          const f = notes[i % notes.length]
          tone(ac, out, f, base, 0.28, 'square', 0.09)
          tone(ac, out, f * 3, base, 0.14, 'triangle', 0.03)
        }
      },
      // 轻松海浪：低频起伏的柔和噪声，10 秒连续不断。
      waves(ac, out, from, to) {
        waveNoise(ac, out, from, to)
      },
      // 梦幻和弦：Cmaj7 长音缓慢铺开，柔和治愈。
      chord(ac, out, from, to) {
        const notes = [261.63, 329.63, 392.0, 493.88]
        for (let base = from; base < to; base += 3.0) {
          notes.forEach((f) => tone(ac, out, f, base, 2.8, 'sine', 0.085))
          tone(ac, out, 523.25, base + 0.4, 2.4, 'triangle', 0.045)
        }
      },
    }

    /**
     * 播放所选音效，持续 10 秒；返回停止函数。
     * @param config 当前配置（soundId / volume）
     * @param onEnded 音效自然结束或手动停止时的回调，用于复位「播放中…」状态。
     */
    function playSelected(config, onEnded) {
      const done = typeof onEnded === 'function' ? onEnded : () => {}
      const AudioCtor = window.AudioContext || window.webkitAudioContext
      if (!AudioCtor || !SOUND_BUILDERS[config.soundId]) {
        done()
        return () => {}
      }
      let ac
      try {
        ac = new AudioCtor()
      } catch (_) {
        done()
        return () => {}
      }
      const master = ac.createGain()
      const from = ac.currentTime + 0.06
      const to = from + 10
      master.gain.setValueAtTime(config.volume * 0.55, from)
      master.gain.setValueAtTime(config.volume * 0.55, to - 0.6)
      master.gain.linearRampToValueAtTime(0.0001, to)
      master.connect(ac.destination)
      try {
        SOUND_BUILDERS[config.soundId](ac, master, from, to)
      } catch (_) {
        try { ac.close().catch(() => {}) } catch (_e) { /* 已关闭 */ }
        done()
        return () => {}
      }
      let stopped = false
      let timer = null
      // 浏览器自动播放策略可能让 AudioContext 处于 suspended：首次用户手势时恢复。
      const onGesture = () => {
        if (ac.state === 'suspended') ac.resume().catch(() => {})
      }
      window.addEventListener('pointerdown', onGesture)
      window.addEventListener('keydown', onGesture)
      const finish = () => {
        if (stopped) return
        stopped = true
        if (timer) clearTimeout(timer)
        window.removeEventListener('pointerdown', onGesture)
        window.removeEventListener('keydown', onGesture)
        try { ac.close().catch(() => {}) } catch (_e) { /* 已关闭 */ }
        done()
      }
      const scheduleEnd = () => {
        if (stopped) return
        onGesture()
        // 从恢复播放的时刻起计时 10 秒，避免挂起时被提前关闭。
        timer = setTimeout(finish, 10600)
      }
      if (ac.state === 'suspended') {
        ac.resume().then(scheduleEnd, finish)
      } else {
        scheduleEnd()
      }
      return finish
    }

    // ---------------------------------------------------------------- 状态仓库
    // 模块级 store，让侧边栏按钮、设置浮层与 shell.overlay 弹框共享同一份配置与状态。
    const state = {
      config: loadConfig(),
      cardOpen: false,
      settingsOpen: false,
      popup: false,
      soundBlocked: false,
      firedKey: readJSON(FIRED_KEY) || '',
      toast: '',
      stopSound: null,
      soundEnabled: false,
      // 侧栏按钮悬停时的锚点矩形，由 shell.overlay 中的 HoverTip 读取并绘制。
      hoverTip: null,
    }
    const listeners = new Set()
    let prevPhase = phaseInfo(Date.now(), state.config).phase
    let toastTimer = null

    function snapshot() {
      return { ...state }
    }
    function update(patch) {
      Object.assign(state, patch)
      listeners.forEach((fn) => fn())
    }
    function subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }
    function stopSound() {
      if (state.stopSound) {
        state.stopSound()
        update({ stopSound: null })
      }
    }
    function playSound() {
      stopSound()
      // 任何主动播放（试听、弹框按钮）都视为用户手势，解锁后续自动播放。
      update({ soundEnabled: true, soundBlocked: false })
      const stop = playSelected(state.config, () => update({ stopSound: null }))
      // playSelected 在无 Web Audio 时会同步回调 done()；空函数不应写入 stopSound，
      // 否则卡片上的「播放音效」会被误判为播放中。
      if (typeof stop === 'function' && state.stopSound === null) update({ stopSound: stop })
    }
    function maybeFire(nowMs) {
      const cfg = state.config
      const info = phaseInfo(nowMs, cfg)
      // 仅在「已下班」阶段弹出庆祝卡片。
      if (info.phase !== 'off') return false
      const key = firedKey(nowMs, cfg.hour, cfg.minute)
      if (state.firedKey === key) return false
      update({ firedKey: key, popup: true })
      writeJSON(FIRED_KEY, key)
      if (cfg.soundOn) {
        if (state.soundEnabled) {
          playSound()
        } else {
          // 无用户手势时 AudioContext 通常被挂起，提示用户点击弹框中的播放按钮。
          update({ soundBlocked: true })
        }
      }
      return true
    }
    function tick(nowMs) {
      const phase = phaseInfo(nowMs, state.config).phase
      // 只有从其它阶段跨进「已下班」时才弹框，保证每天（每个下班时刻）只弹一次。
      if (phase === 'off' && prevPhase !== 'off') maybeFire(nowMs)
      prevPhase = phase
    }
    function closePopup() {
      stopSound()
      update({ popup: false, cardOpen: false, soundBlocked: false })
    }
    function saveConfig(next) {
      stopSound()
      writeJSON(STORAGE_KEY, next)
      update({ config: next, settingsOpen: false, toast: 'saved' })
      // 先排期 toast 的自动收起，再走下面的补弹判断，保证提示一定会自己消失。
      if (toastTimer) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => {
        if (state.toast === 'saved') update({ toast: '' })
        toastTimer = null
      }, 2400)
      // 把下班时间改成一个已经过去的新时刻时立即提醒一次；是否重复由去重键（含时刻）决定，
      // 因此只改音效不会重弹，改成另一个已过去的时刻则会再提醒一次。
      const phase = phaseInfo(Date.now(), next).phase
      if (phase === 'off') maybeFire(Date.now())
      // 补弹不经过 tick，这里同步「上一秒的阶段」，避免下一次 tick 判成刚跨过点。
      prevPhase = phase
    }

    function useStore() {
      const [, force] = useState(0)
      useEffect(() => subscribe(() => force((v) => v + 1)), [])
      return snapshot()
    }

    // ---------------------------------------------------------------- UI 组件
    /** 时钟图标，随状态着色。 */
    function ClockIcon({ color, size }) {
      const s = size || 15
      return h('svg', {
        width: s, height: s, viewBox: '0 0 16 16', fill: 'none',
        stroke: color, strokeWidth: 1.4, strokeLinecap: 'round',
        'aria-hidden': 'true', style: { flex: 'none' },
      }, [
        h('circle', { key: 'face', cx: 8, cy: 8, r: 6.2 }),
        h('path', { key: 'hour', d: 'M8 4.6V8l2.4 1.4' }),
      ])
    }

    /** 齿轮图标，放在状态卡片右上角打开设置。 */
    function GearIcon({ color, size }) {
      const s = size || 16
      return h('svg', {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none',
        stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', style: { flex: 'none' },
      }, [
        h('circle', { key: 'c', cx: 12, cy: 12, r: 3 }),
        h('path', {
          key: 'teeth',
          d: 'M19.4 15a1.7 1.7 0 00.34 1.88l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.88-.34 1.7 1.7 0 00-1.03 1.56V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-1.1-1.56 1.7 1.7 0 00-1.88.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.7 1.7 0 00.34-1.88 1.7 1.7 0 00-1.56-1.03H3a2 2 0 110-4h.09A1.7 1.7 0 004.65 8.9a1.7 1.7 0 00-.34-1.88l-.06-.06a2 2 0 112.83-2.83l.06.06a1.7 1.7 0 001.88.34H9.5a1.7 1.7 0 001.03-1.56V3a2 2 0 114 0v.09a1.7 1.7 0 001.03 1.56 1.7 1.7 0 001.88-.34l.06-.06a2 2 0 112.83 2.83l-.06.06a1.7 1.7 0 00-.34 1.88v.04a1.7 1.7 0 001.56 1.03H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.51 1.03z',
        }),
      ])
    }

    const inputStyle = {
      boxSizing: 'border-box', width: 62, padding: '3px 6px',
      border: '1px solid var(--dsw-alias-border-l1, #d0d5dd)',
      borderRadius: 6, background: 'var(--dsw-alias-bg-base, transparent)',
      color: 'var(--dsw-alias-label-primary, inherit)',
      fontFamily: 'inherit', fontSize: 12,
    }
    const buttonStyle = {
      padding: '4px 10px', borderRadius: 6, cursor: 'pointer',
      border: '1px solid var(--dsw-alias-border-l1, #d0d5dd)',
      background: 'var(--dsw-alias-bg-base, transparent)',
      color: 'var(--dsw-alias-label-primary, inherit)',
      fontFamily: 'inherit', fontSize: 12,
    }
    const primaryButtonStyle = {
      ...buttonStyle,
      background: BRAND_BLUE, borderColor: BRAND_BLUE, color: '#fff', fontWeight: 600,
    }

    /** 设置面板：修改上班/下班小时与分钟、选择音效、试听与保存。 */
    function SettingsPanel({ t }) {
      const st = useStore()
      const [draft, setDraft] = useState(() => ({ ...st.config }))
      const [error, setError] = useState('')

      useEffect(() => {
        setDraft({ ...st.config })
        setError('')
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [st.settingsOpen])

      const label = (text) => h('label', {
        style: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, opacity: 0.85 },
      }, text)

      return h('div', {
        style: {
          boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 10,
          width: 300, maxWidth: '100%', padding: 12,
          border: '1px solid var(--dsw-alias-border-l1, transparent)',
          borderRadius: 12, background: 'var(--dsw-alias-bg-layer-1, #fff)',
          color: 'var(--dsw-alias-label-primary, inherit)',
          fontFamily: 'var(--dsw-font-family, system-ui)', fontSize: 12,
          boxShadow: '0 6px 18px rgba(0,0,0,0.08)',
        },
      }, [
        h('div', { key: 'title', style: { fontWeight: 600, fontSize: 13 } }, t('settings.title')),
        // 上班时间
        h('div', { key: 'work', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
          h('div', { key: 'hint', style: { fontSize: 11, opacity: 0.85 } }, t('settings.order')),
          h('div', { key: 'row', style: { display: 'flex', gap: 10 } }, [
            h('div', { key: 'wh', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
              label(t('settings.workHour')),
              h('input', {
                type: 'number', min: 0, max: 23, step: 1, value: draft.workHour,
                'aria-label': t('settings.workHour'),
                style: inputStyle,
                onChange: (e) => setDraft({ ...draft, workHour: e.target.value }),
              }),
            ]),
            h('div', { key: 'wm', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
              label(t('settings.workMinute')),
              h('input', {
                type: 'number', min: 0, max: 59, step: 1, value: draft.workMinute,
                'aria-label': t('settings.workMinute'),
                style: inputStyle,
                onChange: (e) => setDraft({ ...draft, workMinute: e.target.value }),
              }),
            ]),
          ]),
        ]),
        // 下班时间
        h('div', { key: 'off', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
          h('div', { key: 'hint', style: { fontSize: 11, opacity: 0.85 } }, t('settings.orderHint')),
          h('div', { key: 'row', style: { display: 'flex', gap: 10 } }, [
            h('div', { key: 'h', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
              label(t('settings.hour')),
              h('input', {
                type: 'number', min: 0, max: 23, step: 1, value: draft.hour,
                'aria-label': t('settings.hour'),
                style: inputStyle,
                onChange: (e) => setDraft({ ...draft, hour: e.target.value }),
              }),
            ]),
            h('div', { key: 'm', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
              label(t('settings.minute')),
              h('input', {
                type: 'number', min: 0, max: 59, step: 1, value: draft.minute,
                'aria-label': t('settings.minute'),
                style: inputStyle,
                onChange: (e) => setDraft({ ...draft, minute: e.target.value }),
              }),
            ]),
          ]),
        ]),
        h('div', { key: 'sound', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, [
          label(t('settings.sound')),
          h('select', {
            value: draft.soundId,
            'aria-label': t('settings.sound'),
            style: { ...inputStyle, width: '100%' },
            onChange: (e) => setDraft({ ...draft, soundId: e.target.value }),
          }, SOUND_IDS.map((id) => h('option', { key: id, value: id }, t('sound.' + id)))),
        ]),
        h('label', {
          key: 'on',
          style: { display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' },
        }, [
          h('input', {
            type: 'checkbox', checked: draft.soundOn,
            onChange: (e) => setDraft({ ...draft, soundOn: e.target.checked }),
          }),
          h('span', {}, t('settings.soundOn')),
        ]),
        error ? h('div', { key: 'err', role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary, #d92d20)', fontSize: 11 } }, error) : null,
        h('div', { key: 'actions', style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, [
          h('button', {
            type: 'button', style: buttonStyle,
            onClick: () => {
              const preview = { ...state.config, soundId: draft.soundId, soundOn: draft.soundOn }
              stopSound()
              const stop = playSelected(preview, () => update({ stopSound: null }))
              update({ soundEnabled: true })
              // 无 Web Audio / 音效非法时 playSelected 会立即回调 done()，此时 stop 是空函数，
              // 不能写进 stopSound，否则「播放中…」与无效「停止」按钮会一直卡住。
              if (typeof stop === 'function' && state.stopSound === null) update({ stopSound: stop })
            },
          }, st.stopSound ? t('settings.testing') : t('settings.test')),
          st.stopSound ? h('button', {
            type: 'button', style: buttonStyle, onClick: stopSound,
          }, t('settings.stop')) : null,
          h('button', {
            type: 'button', style: primaryButtonStyle,
            onClick: () => {
              const rawWorkHour = String(draft.workHour).trim()
              const rawWorkMinute = String(draft.workMinute).trim()
              const rawHour = String(draft.hour).trim()
              const rawMinute = String(draft.minute).trim()
              const nums = [rawWorkHour, rawWorkMinute, rawHour, rawMinute]
              if (nums.some((s) => !/^\d{1,2}$/.test(s))) {
                setError(t('settings.invalid'))
                return
              }
              const [workHour, workMinute, hour, minute] = nums.map(Number)
              if ([workHour, hour].some((v) => v < 0 || v > 23) ||
                  [workMinute, minute].some((v) => v < 0 || v > 59)) {
                setError(t('settings.invalid'))
                return
              }
              if (!validOrder(workHour, workMinute, hour, minute)) {
                setError(t('settings.invalidOrder'))
                return
              }
              saveConfig({
                workHour, workMinute, hour, minute,
                soundId: draft.soundId,
                soundOn: draft.soundOn, volume: state.config.volume,
              })
            },
          }, t('settings.save')),
          h('button', {
            type: 'button', style: buttonStyle,
            onClick: () => update({ settingsOpen: false }),
          }, t('settings.cancel')),
        ]),
      ])
    }

    /**
     * 侧边栏底部触发按钮，位于「设置」旁（sidebar.footer.action slot）。
     * @param props - slot owner 传入的 { wide } 以及注入的 { t }。
     */
    function FooterAction(props) {
      const { t, wide } = props
      const st = useStore()
      const [now, setNow] = useState(() => Date.now())
      // 悬停提示不渲染在侧栏里：侧栏底部容器 overflow 裁剪 + transform 会破坏 fixed，
      // 因此把锚点矩形写进模块级 store，由 shell.overlay 里的 HoverTip 负责绘制。
      // 这里只维护"是否悬停"的布尔值；也不用 native title——每秒重建 title 属性会让提示闪烁。
      const [hover, setHover] = useState(false)
      // callback ref 保存按钮 DOM，避免依赖 useRef（Client 内置只保证 useState/useEffect）。
      const [bag] = useState(() => ({ el: null, text: '', report: null }))
      const wrapRef = (el) => { bag.el = el }

      useEffect(() => { ensureStyle() }, [])

      // 这里只负责按钮上倒计时数字的刷新；到点弹框由 apply 中的模块级
      // 定时器驱动，即使侧栏折叠导致按钮卸载也不会漏掉提醒。
      useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(id)
      }, [])

      const cfg = st.config
      const info = phaseInfo(now, cfg)
      const off = info.phase === 'off'
      const beforeWork = info.phase === 'beforeWork'
      const accent = off ? GREEN : BRAND_BLUE
      const { hours, minutes, seconds } = splitTime(info.left)
      const timeLabel = two(info.targetHour) + ':' + two(info.targetMinute)
      const clock = `${two(hours)}:${two(minutes)}:${two(seconds)}`

      // 提示同时给出阶段目标标签（上班时间 / 下班时间），避免只显示裸时刻。
      const targetLabel = fmt(t, beforeWork ? 'countdown.workTarget' : 'countdown.target', { time: timeLabel })
      const ariaLabel = off
        ? t('countdown.celebrate')
        : `${t(beforeWork ? 'countdown.toWork' : 'countdown.label')} ${clock}（${targetLabel}）`
      // 供 report() 读取当前文案：监听器不再依赖 ariaLabel，避免每秒重建。
      bag.text = ariaLabel

      // 角标在按钮右侧：未到下班显示 HH:MM:SS，下班后显示绿勾 +「已下班」。
      const badge = off
        ? h('span', { key: 'badge', style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, [
          h('svg', {
            key: 'tick', viewBox: '0 0 24 24', fill: 'none',
            stroke: GREEN, strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round',
            'aria-hidden': 'true',
          }, [
            h('circle', { key: 'c', cx: 12, cy: 12, r: 10 }),
            h('path', { key: 'tickPath', d: 'M7.2 12.3l3.2 3.2 6.4-6.9' }),
          ]),
          h('span', { key: 'text' }, t('badge.off')),
        ])
        : clock

      // 悬停：把按钮矩形的左上/右上坐标交给 overlay 里的 HoverTip 绘制。
      // 提示不放在侧栏 DOM 里，避免被 overflow:hidden 或 transform 裁掉 / 错位。
      // 监听器只在悬停状态切换时增删一次，不随每秒倒计时重建。
      useEffect(() => {
        if (!hover) {
          // 未悬停时只在确有残留时才写 null，避免每秒一次的无效广播。
          if (state.hoverTip !== null) update({ hoverTip: null })
          return undefined
        }
        const report = () => {
          const el = bag.el
          if (el === null) return
          const rect = el.getBoundingClientRect()
          update({ hoverTip: { text: bag.text, left: rect.left, right: rect.right, mid: rect.top + rect.height / 2 } })
        }
        bag.report = report
        report()
        window.addEventListener('scroll', report, true)
        window.addEventListener('resize', report)
        return () => {
          bag.report = null
          window.removeEventListener('scroll', report, true)
          window.removeEventListener('resize', report)
        }
      }, [hover])

      // 提示里的剩余时间每秒都在变：文本变化时用同一套上报逻辑刷新文案与锚点，
      // 两者一次写完，不做无意义的重复广播。
      useEffect(() => {
        if (bag.report === null) return
        if (state.hoverTip === null || state.hoverTip.text === ariaLabel) return
        bag.report()
      }, [ariaLabel, hover])

      // 卸载时清掉，避免侧栏折叠后残留一条提示。
      useEffect(() => () => { if (state.hoverTip !== null) update({ hoverTip: null }) }, [])

      return h('span', {
        className: 'docw-wrap',
        ref: wrapRef,
        'data-plugin': 'dsh-offwork-countdown',
        'data-wide': wide === false ? 'false' : 'true',
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onFocus: () => setHover(true),
        onBlur: () => setHover(false),
      }, [
        h('button', {
          key: 'trigger',
          type: 'button',
          className: 'docw-trigger',
          'data-wide': wide === false ? 'false' : 'true',
          'aria-label': ariaLabel,
          onClick: () => update({ cardOpen: !state.cardOpen }),
        }, h(ClockIcon, { color: accent, size: 18 })),
        h('button', {
          key: 'badge',
          type: 'button',
          className: 'docw-badge' + (off ? ' docw-badge-off' : ''),
          'aria-label': off ? t('badge.off') : ariaLabel,
          onClick: () => update({ cardOpen: !state.cardOpen }),
        }, badge),
        h('span', {
          key: 'live', 'aria-live': 'polite', 'aria-atomic': 'true', style: SR_ONLY,
        }, off ? t('countdown.celebrate') : ''),
      ])
    }

    /**
     * 计算提示框坐标（纯函数，便于校验）。
     * 默认贴锚点右侧；右侧放不下就翻到左侧；最后夹紧在视口内。
     * @param anchor - { left, right, mid } 锚点矩形（视口坐标）。
     * @param box - { width, height } 提示框实测尺寸。
     */
    function placeTip(anchor, box, vw, vh, margin) {
      const gap = margin === undefined ? 8 : margin
      let left = anchor.right + gap
      if (left + box.width > vw - gap) left = anchor.left - box.width - gap
      // 边距 8 只会大于 max(gap, ...)；夹紧时用 Math.max 保证视口极窄也不出现负坐标，
      // 提示自身有 max-width:min(70vw,420px)+max-height:calc(100vh-16px)，不会超出可用区域。
      left = clampBetween(left, gap, Math.max(gap, vw - box.width - gap))
      const top = clampBetween(anchor.mid - box.height / 2, gap, Math.max(gap, vh - box.height - gap))
      return { left, top }
    }

    /** 把值夹到 [min, max] 区间；max 小于 min 时以 min 为准，保证不出负坐标。 */
    function clampBetween(value, min, max) {
      const upper = Math.max(min, max)
      return Math.min(Math.max(min, value), upper)
    }

    /**
     * 悬停提示：绘制在 shell.overlay，脱离侧栏容器，所以不会被 overflow 裁剪。
     * 样式对齐参考图：近黑实心圆角浮层 + 白字；紧贴按钮右侧，右侧放不下时翻到左边，
     * 再夹紧在视口内并实测宽度，保证整条文字始终完整显示。
     */
    function HoverTip() {
      const st = useStore()
      const tip = st.hoverTip
      // 用 callback ref 持 DOM，不依赖 React.useRef（Client 内置只保证 useState/useEffect）。
      const [bag] = useState(() => ({ el: null, corr: 0, target: null }))
      const [pos, setPos] = useState(null)

      // 只在锚点或文案变化时重算坐标：文案每秒刷新但长度不变（数字替换），
      // 位置不变就不必反复读布局。
      // 锚点 + 文本长度共同决定坐标：文案从倒计时切成庆祝语时宽度会变，需要重算。
      const anchor = tip === null ? null : tip.left + ':' + tip.right + ':' + Math.round(tip.mid) + ':' + tip.text.length
      const hidden = tip === null || st.settingsOpen || st.popup || st.cardOpen
      useEffect(() => {
        if (hidden || anchor === null) {
          bag.corr = 0
          bag.target = null
          setPos(null)
          return
        }
        // 锚点变化说明按钮移动了，旧的补偿量不再适用，重置计数。
        bag.corr = 0
        const el = bag.el
        if (el === null) return
        const box = el.getBoundingClientRect()
        // 记下目标坐标：自校正始终朝这个固定目标收敛，不会因补偿而漂移。
        bag.target = placeTip(tip, box, window.innerWidth, window.innerHeight, 8)
        setPos(bag.target)
      }, [anchor, hidden])

      // 祖先若带 transform/filter，fixed 会相对该祖先定位而不是视口，导致整体偏移。
      // 这里用实测位置与目标位置的差值补偿，一轮即收敛；最多两轮，防止异常布局死循环。
      useEffect(() => {
        if (pos === null || bag.target === null) return
        const el = bag.el
        if (el === null || bag.corr >= 2) return
        const box = el.getBoundingClientRect()
        const dx = bag.target.left - box.left
        const dy = bag.target.top - box.top
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          bag.corr += 1
          setPos({ left: pos.left + dx, top: pos.top + dy })
        }
      }, [pos])

      // 设置面板或下班卡片打开时不再显示悬停提示，避免浮层叠在遮罩上面。
      if (hidden) return null
      return h('div', {
        ref: (el) => { bag.el = el },
        // 文本与按钮 aria-label 完全一致，标记为装饰，避免读屏重复播报。
        'aria-hidden': 'true',
        'data-plugin': 'dsh-offwork-countdown-tip',
        className: 'docw-tip',
        // 首帧藏在屏外量宽，拿到坐标后立刻显示，避免出现在错误的起始位置闪一下。
        style: pos === null ? { left: -9999, top: 0, visibility: 'hidden' } : { left: pos.left, top: pos.top },
      }, tip.text)
    }

    /** 设置浮层：包裹 SettingsPanel，注册在 shell.overlay，frame-wide。 */
    function SettingsOverlay({ t }) {
      const st = useStore()
      useEffect(() => {
        const onKey = (e) => {
          // 只关闭最上层：设置打开时先关设置，不去动下班弹框。
          if (e.key === 'Escape' && state.settingsOpen && !state.popup) {
            update({ settingsOpen: false })
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])
      if (!st.settingsOpen) return null
      return h('div', {
        'data-plugin': 'dsh-offwork-countdown-settings',
        role: 'presentation',
        onMouseDown: (e) => { if (e.target === e.currentTarget) update({ settingsOpen: false }) },
        style: {
          // 设置浮层必须高于状态卡片（卡片 z-index 1200），
          // 否则从卡片齿轮打开设置时会被卡片遮罩挡住、点不到。
          position: 'fixed', inset: 0, zIndex: 1300,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.32)', padding: 20,
          fontFamily: 'var(--dsw-font-family, system-ui)',
        },
      }, [
        h('div', {
          key: 'dialog',
          role: 'dialog', 'aria-modal': 'true', 'aria-label': t('settings.title'),
        }, h(SettingsPanel, { key: 'panel', t })),
      ])
    }

    /** 保存成功提示，同样挂在 shell.overlay。 */
    function Toast({ t }) {
      const st = useStore()
      if (st.toast !== 'saved') return null
      return h('div', {
        role: 'status',
        style: {
          position: 'fixed', left: '50%', bottom: 28, transform: 'translateX(-50%)',
          zIndex: 1210, padding: '8px 14px', borderRadius: 999,
          background: 'var(--dsw-alias-bg-layer-2, #f2f4f7)',
          color: 'var(--dsw-alias-label-primary, inherit)',
          boxShadow: '0 6px 18px rgba(0,0,0,0.16)',
          fontFamily: 'var(--dsw-font-family, system-ui)', fontSize: 12,
        },
      }, t('settings.saved'))
    }

    /**
     * 状态卡片，注册在 shell.overlay（frame-wide floating layer）。
     * 手动点击角标（cardOpen）与到点自动提醒（popup）共用这一组件：
     *  - 上班前：显示「距离上班」+ 大字 HH:MM:SS + 进度条；
     *  - 工作中：显示「距离下班」+ 大字 HH:MM:SS + 进度条；
     *  - 下班后：显示「已下班 / 今天辛苦了。」庆祝卡片。
     * 右上角齿轮可打开设置面板，底部「关闭」按钮关闭卡片。
     */
    function Popup({ t }) {
      const st = useStore()
      const cfg = st.config
      const open = st.popup || st.cardOpen
      const [now, setNow] = useState(() => Date.now())

      // 卡片打开时每秒刷新倒计时数字与进度条。
      useEffect(() => {
        if (!open) return
        const id = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(id)
      }, [open])

      useEffect(() => {
        const onKey = (e) => {
          if (e.key === 'Escape' && open) {
            if (state.settingsOpen) update({ settingsOpen: false })
            else closePopup()
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open])

      // 设置浮层（z-index 1300）打开时隐藏卡片，避免两层遮罩叠加；
      // 关闭设置后卡片自动恢复（齿轮从卡片进入的路径不会丢上下文）。
      if (!open || st.settingsOpen) return null

      const info = phaseInfo(now, cfg)
      const off = info.phase === 'off'
      const beforeWork = info.phase === 'beforeWork'
      const { hours, minutes, seconds } = splitTime(info.left)
      const clock = `${two(hours)}:${two(minutes)}:${two(seconds)}`
      const timeLabel = two(info.targetHour) + ':' + two(info.targetMinute)
      const percent = progressPercent(now, cfg)

      return h('div', {
        'data-plugin': 'dsh-offwork-countdown-popup',
        role: 'presentation',
        onMouseDown: (e) => { if (e.target === e.currentTarget) closePopup() },
        style: {
          position: 'fixed', inset: 0, zIndex: 1200,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.38)', padding: 20,
          fontFamily: 'var(--dsw-font-family, system-ui)',
        },
      }, [
        h('div', {
          key: 'card',
          role: 'dialog', 'aria-modal': 'true',
          'aria-label': off ? t('popup.title') : t(beforeWork ? 'card.toWork' : 'card.title'),
          style: {
            boxSizing: 'border-box', width: 360, maxWidth: '100%',
            padding: '22px 26px 22px', borderRadius: 16,
            background: 'var(--dsw-alias-bg-base, #fff)',
            color: 'var(--dsw-alias-label-primary, inherit)',
            boxShadow: '0 18px 50px rgba(0,0,0,0.22)',
          },
        }, [
          h('div', {
            key: 'top',
            style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
          }, [
            h('div', {
              key: 'head',
              style: { display: 'flex', alignItems: 'center', gap: 8, color: off ? GREEN : 'var(--dsw-alias-label-secondary, inherit)', fontWeight: 600, fontSize: 15 },
            }, [
              off ? h('svg', {
                key: 'tickIcon', width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none',
                stroke: GREEN, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
                'aria-hidden': 'true',
              }, [
                h('circle', { key: 'c', cx: 12, cy: 12, r: 10 }),
                h('path', { key: 'tick', d: 'M7.5 12.4l3 3 6-6.4' }),
              ]) : h(ClockIcon, { key: 'clockIcon', color: BRAND_BLUE, size: 18 }),
              h('span', {}, off ? t('popup.title') : t(beforeWork ? 'card.toWork' : 'card.title')),
            ]),
            h('button', {
              key: 'gear', type: 'button', 'aria-label': t('card.settings'),
              onClick: () => update({ settingsOpen: true }),
              style: {
                display: 'grid', placeItems: 'center', width: 28, height: 28,
                padding: 0, border: 0, borderRadius: 8, background: 'transparent',
                color: 'var(--dsw-alias-label-secondary, inherit)', cursor: 'pointer',
              },
            }, h(GearIcon, { color: 'var(--dsw-alias-label-secondary, inherit)', size: 16 })),
          ]),
          h('div', {
            key: 'message',
            style: off
              ? { margin: '18px 0 22px', color: GREEN, fontSize: 30, fontWeight: 700, letterSpacing: 1 }
              : { margin: '18px 0 22px', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: 40, fontWeight: 700, letterSpacing: 2, fontVariantNumeric: 'tabular-nums' },
          }, off ? t('popup.message') : clock),
          h('div', {
            key: 'progress',
            style: { height: 7, borderRadius: 999, background: off ? GREEN : 'var(--dsw-alias-border-l2, #e4e7ec)', overflow: 'hidden' },
          }, h('div', { style: { width: percent + '%', height: '100%', background: off ? GREEN : BRAND_BLUE, transition: 'width 0.4s' } })),
          h('div', {
            key: 'foot',
            style: {
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              marginTop: 14, color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 13,
            },
          }, [
            h('span', {}, off
              ? fmt(t, 'popup.next', { time: timeLabel })
              : fmt(t, beforeWork ? 'card.workTarget' : 'card.target', { time: timeLabel })),
            h('span', {}, off ? t('popup.progress') : fmt(t, 'card.progress', { percent })),
          ]),
          st.soundBlocked ? h('div', {
            key: 'blocked', role: 'status',
            style: {
              marginTop: 12, padding: '8px 10px', borderRadius: 8,
              background: 'var(--dsw-alias-bg-layer-2, #f2f4f7)',
              color: 'var(--dsw-alias-label-secondary, inherit)', fontSize: 12,
            },
          }, t('popup.soundBlocked')) : null,
          h('div', {
            key: 'actions',
            style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 24 },
          }, [
            h('button', {
              type: 'button', 'aria-label': off ? t('popup.done') : t('card.close'),
              onClick: closePopup, style: buttonStyle,
            }, off ? t('popup.done') : t('card.close')),
            cfg.soundOn ? h('button', {
              type: 'button', onClick: playSound,
              style: { ...buttonStyle, borderColor: BRAND_BLUE, color: BRAND_BLUE },
            }, t('popup.play')) : null,
          ]),
        ]),
      ])
    }

    /** 把所有 frame-wide 浮层收拢到一个 shell.overlay 条目。 */
    function OverlayEntry(props) {
      return h(React.Fragment, null, [
        h(HoverTip, { key: 'tip' }),
        h(SettingsOverlay, { key: 'settings', t: props.t }),
        h(Popup, { key: 'popup', t: props.t }),
        h(Toast, { key: 'toast', t: props.t }),
      ])
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(LOCALE_NS, { zh, en }),
        'dsh-offwork-countdown: dictionaries',
      )
      const t = ctx.locale.bind(LOCALE_NS)

      // 入口从输入框下方移到侧边栏底部，「设置」旁边。
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'offwork-countdown',
        order: 20,
        registrant: 'dsh-offwork-countdown',
        inject: () => ({ t }),
      }, FooterAction))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'offwork-countdown-popup',
        order: 10,
        registrant: 'dsh-offwork-countdown',
        inject: () => ({ t }),
      }, OverlayEntry))

      // 模块级到点检测：不依赖侧栏按钮是否挂载，折叠侧栏也能按时弹框。
      // 到点时若用户已手动打开卡片（cardOpen），共用同一张卡片直接切换到庆祝形态。
      const tickId = setInterval(() => tick(Date.now()), 1000)
      ctx.effect(() => () => clearInterval(tickId), 'dsh-offwork-countdown: tick')

      // 卸载时停止提示音与遗留的 toast 定时器，避免插件禁用后声音继续或状态漂移。
      ctx.effect(() => () => {
        stopSound()
        if (toastTimer) clearTimeout(toastTimer)
      }, 'dsh-offwork-countdown: sound cleanup')
    }

    exports.remainingMs = remainingMs
    exports.phaseInfo = phaseInfo
    exports.progressPercent = progressPercent
    exports.validOrder = validOrder
    exports.splitTime = splitTime
    exports.loadConfig = loadConfig
    exports.playSelected = playSelected
    exports.FooterAction = FooterAction
    exports.HoverTip = HoverTip
    exports.placeTip = placeTip
    exports.clampBetween = clampBetween
    exports.StatusCard = Popup
    exports.Popup = Popup
    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
