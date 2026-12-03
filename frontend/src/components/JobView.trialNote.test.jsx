import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({
  getJob: vi.fn(),
  cancelJob: vi.fn(),
  screenshotUrl: () => '',
}))

import { getJob } from '../lib/api.js'
import JobView from './JobView.jsx'

const FREE_APP = {
  job_id: 'abc',
  status: 'succeeded',
  stage: 'deploying',
  activity: [],
  timings: { stages: {}, total_seconds: 90 },
  deploy_url: 'https://notes-abc.vercel.app',
  app_name: 'notes-abc',
  trial: true,
  database_name: 'notes-abc-db',
}

afterEach(cleanup)

describe('JobView free trial app note', () => {
  it('does not ask for an own key when own keys are switched off', async () => {
    getJob.mockResolvedValue(FREE_APP)
    render(<JobView jobId="abc" ownKeys={false} canBuy />)
    const note = await screen.findByText(/deleted after 24 hours/)
    expect(note.textContent).toMatch(/a bought build/)
    expect(note.textContent).not.toMatch(/key/i)
  })

  it('still points to an own key when own keys are on', async () => {
    getJob.mockResolvedValue(FREE_APP)
    render(<JobView jobId="abc" />)
    const note = await screen.findByText(/deleted after 24 hours/)
    expect(note.textContent).toMatch(/your own AI key/)
  })

  it('says nothing about deletion for an app without a database', async () => {
    getJob.mockResolvedValue({ ...FREE_APP, database_name: '' })
    render(<JobView jobId="abc" ownKeys={false} />)
    await screen.findByRole('link', { name: FREE_APP.deploy_url })
    expect(screen.queryByText(/deleted after 24 hours/)).toBeNull()
  })
})
