const express = require('express')
const { getAttachment } = require('../services/community-service')
const logger = require('../log')

module.exports = function Index ({ authenticationMiddleware, auditOperation }) {
  const router = express.Router()

  router.use(authenticationMiddleware())

  router.get('/:crn/documents/:documentId/:documentName', async (req, res, next) => {
    const { crn, documentId, documentName } = req.params

    const auditEvent = {
      who: res.locals.user.username,
      subjectType: 'CRN',
      subjectId: crn,
      correlationId: req.id,
      details: { documentId }
    }

    try {
      const result = await auditOperation(
        'DOWNLOAD_BREACH_ATTACHMENT',
        auditEvent,
        async () => {
          const file = await getAttachment(crn, documentId)

          if (!file || !file.data) {
            return { failureReason: 'An error occurred when attempting to load attachment' }
          }

          await new Promise((resolve, reject) => {
            const stream = file.data

            const cleanup = () => {
              stream.removeListener('error', onError)
              stream.removeListener('close', onStreamClose)
              res.removeListener('finish', onFinish)
              res.removeListener('close', onClose)
            }

            const onError = error => {
              cleanup()
              stream.unpipe(res)
              stream.destroy()
              reject(error)
            }

            const onStreamClose = () => {
              if (!stream.readableEnded) {
                onError(new Error('Attachment stream closed before completion'))
              }
            }

            const onFinish = () => {
              cleanup()
              resolve()
            }

            const onClose = () => {
              cleanup()
              stream.unpipe(res)
              stream.destroy()
              reject(new Error('Attachment response closed before completion'))
            }

            stream.once('error', onError)
            stream.once('close', onStreamClose)
            res.once('finish', onFinish)
            res.once('close', onClose)

            if (res.destroyed) {
              onClose()
              return
            }

            try {
              res.attachment(documentName)
              stream.pipe(res)
            } catch (error) {
              onError(error)
            }
          })

          return {}
        },
        result => result.failureReason
      )

      if (result.failureReason) next()
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        logger.error(error, 'An error occurred when attempting to download attachment')
        if (!res.destroyed) res.destroy()
      } else {
        res.removeHeader('Content-Disposition')
        res.removeHeader('Content-Type')
        next(error)
      }
    }
  })

  return router
}
