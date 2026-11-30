import { test, expect } from '@playwright/test'

async function login(page, username) {
  await page.goto('./login')
  await page.getByPlaceholder('输入用户名').fill(username)
  await page.getByPlaceholder('输入密码', { exact: true }).fill('123456')
  await page.locator('button[type=submit]').click()
}

test('patient → triage → booking → payment → doctor record → patient record', async ({ browser }) => {
  test.setTimeout(120000)
  const patientContext = await browser.newContext()
  const doctorContext = await browser.newContext()
  const patient = await patientContext.newPage()
  const doctor = await doctorContext.newPage()
  try {
    await login(patient, 'patient')
    await expect(patient).toHaveURL(/patient\/pre/)

    const composer = patient.locator('textarea').first()
    await composer.fill('咳嗽一周，没有其他不适')
    await patient.getByRole('button', { name: '发送', exact: false }).click()
    await expect(patient.getByText(/预约门诊/)).toBeVisible({ timeout: 30000 })

    await composer.fill('我想预约门诊')
    const triageResponse = patient.waitForResponse(response =>
      response.url().includes('/patient/triage') && response.request().method() === 'POST')
    await patient.getByRole('button', { name: '发送', exact: false }).click()
    expect((await triageResponse).status()).toBe(200)
    await expect(patient.getByRole('button', { name: /确认预约所选时间/ })).toBeVisible({ timeout: 30000 })

    await patient.getByRole('button', { name: /确认预约所选时间/ }).click()
    await expect(patient.getByRole('button', { name: '预约已完成', exact: true })).toBeVisible()
    await patient.goto('./patient/bills')
    await patient.getByRole('button', { name: /立即支付/ }).first().click()
    await patient.getByRole('button', { name: '确认支付', exact: true }).click()
    await expect(patient.getByText('支付成功', { exact: true })).toBeVisible()

    await login(doctor, 'doctor')
    await expect(doctor).toHaveURL(/doctor\/console/)
    const patientRow = doctor.locator('.patient-row').first()
    await expect(patientRow).toBeVisible({ timeout: 30000 })
    await patientRow.click()
    await doctor.getByPlaceholder('症状、持续时间与就诊原因').fill('质检主诉：咳嗽一周')
    await doctor.getByRole('button', { name: /保存草稿/ }).click()
    await expect(doctor.getByText('草稿已保存', { exact: true })).toBeVisible()

    // 已有草稿后再修改，提交必须保留最后一次输入。
    await doctor.getByPlaceholder('明确或初步诊断').fill('质检病历，非真实医疗记录')
    await doctor.getByRole('button', { name: /提交并完成接诊/ }).click()
    await expect(doctor.getByPlaceholder('明确或初步诊断')).toBeDisabled()
    await patient.goto('./patient/records')
    await patient.getByText('质检病历，非真实医疗记录', { exact: true }).first().click()
    await expect(patient.getByText('质检主诉：咳嗽一周', { exact: true }).last()).toBeVisible()
  } finally {
    await patientContext.close()
    await doctorContext.close()
  }
})
