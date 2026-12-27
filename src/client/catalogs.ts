import { defineMessages } from './messages.js'
import enComposer from '../../locale/en/composer.json'
import zhComposer from '../../locale/zh/composer.json'
import enSettings from '../../locale/en/settings.json'
import zhSettings from '../../locale/zh/settings.json'
import enStatistics from '../../locale/en/statistics.json'
import zhStatistics from '../../locale/zh/statistics.json'
import enProtocol from '../../locale/en/protocol.json'
import zhProtocol from '../../locale/zh/protocol.json'
import enSession from '../../locale/en/trace/session.json'
import zhSession from '../../locale/zh/trace/session.json'
import enContext from '../../locale/en/trace/context.json'
import zhContext from '../../locale/zh/trace/context.json'
import enDecision from '../../locale/en/trace/decision.json'
import zhDecision from '../../locale/zh/trace/decision.json'
import enTimeline from '../../locale/en/trace/timeline.json'
import zhTimeline from '../../locale/zh/trace/timeline.json'
import enInspector from '../../locale/en/trace/inspector.json'
import zhInspector from '../../locale/zh/trace/inspector.json'
import enRequest from '../../locale/en/trace/request.json'
import zhRequest from '../../locale/zh/trace/request.json'

// Only the first three catalogs are exposed through the Harness locale namespace.
export const composer = defineMessages(enComposer, zhComposer)
export const settings = defineMessages(enSettings, zhSettings)
export const statistics = defineMessages(enStatistics, zhStatistics)
export const protocol = defineMessages(enProtocol, zhProtocol)
export const session = defineMessages(enSession, zhSession)
export const context = defineMessages(enContext, zhContext)
export const decision = defineMessages(enDecision, zhDecision)
export const timeline = defineMessages(enTimeline, zhTimeline)
export const inspector = defineMessages(enInspector, zhInspector)
export const request = defineMessages(enRequest, zhRequest)
