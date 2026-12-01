const { AuditServiceFactory } = require('@ministryofjustice/hmpps-audit-client')
const logger = require('../log')

const auditService = AuditServiceFactory.configureFromEnv(logger)

const send = async event => {
    try {
        await auditService.logAuditEvent(event, {
            logOnError: true,
            throwOnError: false
        })
    } catch (error) {
        logger.error(error, 'Unexpected error sending audit event')
    }
}

const sendFailure = (action, event, failureReason) => send({
    ...event,
    what: `${action}_FAILURE`,
    details: {
        ...event.details,
        failureReason
    }
})

const auditOperation = async (action, event, operation, getFailureReason = () => undefined) => {

    await send({ ...event, what: `${action}_ATTEMPT` })

    let result
    let failureReason

    try {
        result = await operation()
        failureReason = getFailureReason(result)
    } catch (error) {
        await sendFailure(
            action,
            event,
            error.auditFailureReason || 'Unable to complete operation'
        )
        throw error
    }

    if (failureReason) {
        await sendFailure(action, event, failureReason)
    } else {
        await send({ ...event, what: `${action}_SUCCESS` })
    }

    return result
}

module.exports = { auditOperation }
