export type EmailTemplateKey =
  | 'BOOKING_INQUIRY_CUSTOMER'
  | 'BOOKING_INQUIRY_ADMIN'
  | 'QUOTATION_SENT'
  | 'QUOTATION_ACCEPTED'
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_CANCELLED'
  | 'PASSWORD_RESET'
  | 'CUSTOM_TOUR_RECEIVED'
  | 'CONTACT_SUBMISSION';

export interface TemplateRenderResult {
  subject: string;
  html: string;
  text: string;
}

export function renderEmailTemplate(
  template: EmailTemplateKey,
  vars: Record<string, string | number | undefined>
): TemplateRenderResult {
  const ref = String(vars.reference || '');
  const guest = String(vars.customerName || 'Guest');

  switch (template) {
    case 'BOOKING_INQUIRY_CUSTOMER': {
      const details = [
        vars.serviceType ? `Service: ${vars.serviceType}` : '',
        vars.travelDate ? `Travel Date: ${vars.travelDate}` : '',
        vars.pickupLocation ? `Pickup: ${vars.pickupLocation}` : '',
      ].filter(Boolean);
      const htmlDetails = details.length
        ? `<ul>${details.map((d) => `<li>${d}</li>`).join('')}</ul>`
        : '';
      return {
        subject: `Ceylonix Drive: Booking Request Received (${ref})`,
        text: `Dear ${guest}, we have received your booking inquiry ${ref}.${details.length ? ` (${details.join(' | ')})` : ''} Our Colombo concierge team will review availability and reply shortly.`,
        html: `<p>Dear ${guest},</p><p>We have received your booking inquiry <strong>${ref}</strong>.</p>${htmlDetails}<p>Our Colombo concierge team will review availability and reply shortly.</p>`,
      };
    }
    case 'BOOKING_INQUIRY_ADMIN': {
      const details = [
        vars.serviceType ? `Service: ${vars.serviceType}` : '',
        vars.travelDate ? `Travel Date: ${vars.travelDate}` : '',
        vars.pickupLocation ? `Pickup: ${vars.pickupLocation}` : '',
        vars.customerEmail ? `Email: ${vars.customerEmail}` : '',
        vars.customerPhone ? `Phone: ${vars.customerPhone}` : '',
      ].filter(Boolean);
      const htmlDetails = details.length
        ? `<ul>${details.map((d) => `<li>${d}</li>`).join('')}</ul>`
        : '';
      return {
        subject: `[Dispatch Alert] New Booking Inquiry ${ref}`,
        text: `New inquiry ${ref} submitted by ${guest} for ${vars.serviceType || 'tour'}.${details.length ? ` ${details.join(' | ')}` : ''}`,
        html: `<p>New booking inquiry <strong>${ref}</strong> submitted by <strong>${guest}</strong>.</p>${htmlDetails}`,
      };
    }
    case 'QUOTATION_SENT':
      return {
        subject: `Your Personalized Ceylonix Drive Quotation (${ref})`,
        text: `Dear ${guest}, your quotation ${ref} is ready. View and respond securely at: ${vars.publicUrl || ''}`,
        html: `<p>Dear ${guest},</p><p>Your quotation <strong>${ref}</strong> is ready.</p><p><a href="${vars.publicUrl || '#'}">View Quotation</a></p>`,
      };
    case 'QUOTATION_ACCEPTED':
      return {
        subject: `[Action Required] Quotation ${ref} Accepted by ${guest}`,
        text: `${guest} accepted quotation ${ref}. Proceed to dispatch confirmation.`,
        html: `<p><strong>${guest}</strong> accepted quotation <strong>${ref}</strong>.</p>`,
      };
    case 'BOOKING_CONFIRMED':
      return {
        subject: `Ceylonix Drive: Booking Confirmed (${ref})`,
        text: `Dear ${guest}, your booking ${ref} is confirmed.`,
        html: `<p>Dear ${guest},</p><p>Your booking <strong>${ref}</strong> is confirmed.</p>`,
      };
    case 'BOOKING_CANCELLED':
      return {
        subject: `Ceylonix Drive: Booking Cancelled (${ref})`,
        text: `Dear ${guest}, booking ${ref} has been cancelled.`,
        html: `<p>Dear ${guest},</p><p>Booking <strong>${ref}</strong> has been cancelled.</p>`,
      };
    case 'PASSWORD_RESET':
      return {
        subject: 'Ceylonix Drive Operations: Password Reset Instructions',
        text: `Use the reset token/link before it expires: ${vars.resetUrl || vars.resetToken || ''}`,
        html: `<p>Use this password reset link before it expires: ${vars.resetUrl || ''}</p>`,
      };
    case 'CUSTOM_TOUR_RECEIVED':
      return {
        subject: `Ceylonix Drive: Custom Tour Blueprint Received (${ref})`,
        text: `Dear ${guest}, thank you for submitting custom itinerary request ${ref}.`,
        html: `<p>Dear ${guest},</p><p>Your custom itinerary blueprint <strong>${ref}</strong> has been received.</p>`,
      };
    case 'CONTACT_SUBMISSION':
      return {
        subject: `[Contact Inquiry] ${vars.subject || 'General Inquiry'}`,
        text: `Contact submission from ${guest} (${vars.email || ''}): ${vars.message || ''}`,
        html: `<p>Contact inquiry from <strong>${guest}</strong> (${vars.email || ''})</p><p>${vars.message || ''}</p>`,
      };
  }
}
