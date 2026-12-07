import { useState } from 'react';
import { View } from 'react-native';

import { useT } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';
import type { Application, KycStatus } from '@/lib/types';

import { Banner, Button, Card, Icon, Input, Row, Txt } from './ui';

type Outcome = { status: KycStatus | 'sent'; message: string } | null;

function tone(status: KycStatus | 'sent'): 'success' | 'warning' | 'info' {
  return status === 'verified' ? 'success' : status === 'failed' ? 'warning' : 'info';
}

/**
 * PAN and Aadhaar checks, shown only when they are switched on in the console.
 *
 * Nothing here is a gate. If a check is off, or the vendor is down, the customer sees one
 * calm line saying so and the Next button is untouched — the loan does not wait on a vendor.
 * What a successful check buys is typing: the name and date of birth come back exactly as the
 * lender's own records hold them, which is the difference between an application that goes
 * through and one that comes back.
 */
export function VerifyIdentity({
  applicationId,
  pan,
  onApplication,
}: {
  applicationId: string;
  pan: string | undefined;
  onApplication: (app: Application) => void;
}) {
  const t = useT();
  const config = useApp((s) => s.config);
  const checks = config?.verification;

  const [panText, setPanText] = useState(pan ?? '');
  const [panOut, setPanOut] = useState<Outcome>(null);
  const [panBusy, setPanBusy] = useState(false);

  const [aadhaar, setAadhaar] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [aadhaarOut, setAadhaarOut] = useState<Outcome>(null);
  const [aadhaarBusy, setAadhaarBusy] = useState(false);

  if (!checks?.pan && !checks?.aadhaar) return null;

  const filledLine = (filled: Record<string, string | number>) => {
    const names = Object.keys(filled).map((k) => t(`field.${k}`));
    return names.length ? ` ${t('kyc.filled', { fields: names.join(', ') })}` : '';
  };

  const describe = (status: KycStatus, name: string | null, reason: string | null, filled: Record<string, string | number>) => {
    if (status === 'verified') return `${t('kyc.verified_as', { name: name ?? '' })}.${filledLine(filled)}`;
    if (status === 'unchecked') return `${t('kyc.unchecked')}${reason ? ` (${reason})` : ''}`;
    return reason || t('kyc.failed');
  };

  const checkPan = async () => {
    setPanBusy(true);
    setPanOut(null);
    try {
      const r = await api.verifyPan(panText, applicationId);
      setPanOut({ status: r.status, message: describe(r.status, r.name, r.reason, r.filled) });
      if (r.application) onApplication(r.application);
    } catch (e) {
      setPanOut({ status: 'failed', message: (e as ApiError).message });
    } finally {
      setPanBusy(false);
    }
  };

  const sendOtp = async () => {
    setAadhaarBusy(true);
    setAadhaarOut(null);
    try {
      const r = await api.aadhaarOtp(aadhaar);
      if (r.status === 'sent' && r.request_id) {
        setRequestId(r.request_id);
        setAadhaarOut({ status: 'sent', message: t('kyc.otp_sent') });
      } else {
        setAadhaarOut({ status: r.status === 'unchecked' ? 'unchecked' : 'failed', message: r.reason || t('kyc.failed') });
      }
    } catch (e) {
      setAadhaarOut({ status: 'failed', message: (e as ApiError).message });
    } finally {
      setAadhaarBusy(false);
    }
  };

  const confirmOtp = async () => {
    if (!requestId) return;
    setAadhaarBusy(true);
    try {
      const r = await api.verifyAadhaar(requestId, otp, applicationId);
      setAadhaarOut({ status: r.status, message: describe(r.status, r.name, r.reason, r.filled) });
      if (r.status === 'verified') setRequestId(null);
      if (r.application) onApplication(r.application);
    } catch (e) {
      setAadhaarOut({ status: 'failed', message: (e as ApiError).message });
    } finally {
      setAadhaarBusy(false);
    }
  };

  return (
    <View style={{ gap: 12, marginBottom: 18 }}>
      {checks.pan ? (
        <Card>
          <Row gap={10} style={{ marginBottom: 6 }}>
            <View style={styles.badge}>
              <Icon name="card-account-details-outline" size={20} color={colors.ink} />
            </View>
            <Txt v="h3" style={{ flex: 1 }}>
              {t('kyc.title')}
            </Txt>
          </Row>
          <Txt v="caption" style={{ marginBottom: 12 }}>
            {t('kyc.why')}
          </Txt>
          <Row gap={10} style={{ alignItems: 'stretch' }}>
            <View style={{ flex: 1 }}>
              <Input
                autoCapitalize="characters"
                maxLength={10}
                value={panText}
                placeholder="ABCDE1234F"
                accessibilityLabel={t('field.pan')}
                onChangeText={(s) => setPanText(s.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                style={{ letterSpacing: 2, fontFamily: fonts.bodySemi }}
              />
            </View>
            <Button
              title={t('kyc.verify')}
              size="md"
              variant="ink"
              full={false}
              loading={panBusy}
              disabled={panText.length !== 10}
              onPress={checkPan}
            />
          </Row>
          {panOut ? (
            <Banner tone={tone(panOut.status)} style={{ marginTop: 12 }}>
              {panOut.message}
            </Banner>
          ) : null}
        </Card>
      ) : null}

      {checks.aadhaar ? (
        <Card>
          <Row gap={10} style={{ marginBottom: 6 }}>
            <View style={styles.badge}>
              <Icon name="fingerprint" size={20} color={colors.ink} />
            </View>
            <Txt v="h3" style={{ flex: 1 }}>
              {t('kyc.aadhaar_title')}
            </Txt>
          </Row>
          <Txt v="caption" style={{ marginBottom: 12 }}>
            {t('kyc.aadhaar_why')}
          </Txt>
          {requestId ? (
            <Row gap={10} style={{ alignItems: 'stretch' }}>
              <View style={{ flex: 1 }}>
                <Input
                  keyboardType="number-pad"
                  maxLength={8}
                  value={otp}
                  placeholder="000000"
                  accessibilityLabel={t('kyc.otp_label')}
                  onChangeText={(s) => setOtp(s.replace(/\D/g, ''))}
                  style={{ letterSpacing: 4, fontFamily: fonts.bodySemi }}
                />
              </View>
              <Button title={t('kyc.confirm')} size="md" variant="ink" full={false} loading={aadhaarBusy} disabled={otp.length < 4} onPress={confirmOtp} />
            </Row>
          ) : (
            <Row gap={10} style={{ alignItems: 'stretch' }}>
              <View style={{ flex: 1 }}>
                <Input
                  keyboardType="number-pad"
                  maxLength={14}
                  value={aadhaar}
                  placeholder="0000 0000 0000"
                  accessibilityLabel={t('kyc.aadhaar_label')}
                  onChangeText={(s) => setAadhaar(s.replace(/\D/g, '').slice(0, 12))}
                  style={{ letterSpacing: 3, fontFamily: fonts.bodySemi }}
                />
              </View>
              <Button title={t('kyc.send_otp')} size="md" variant="ink" full={false} loading={aadhaarBusy} disabled={aadhaar.length !== 12} onPress={sendOtp} />
            </Row>
          )}
          {aadhaarOut ? (
            <Banner tone={aadhaarOut.status === 'sent' ? 'info' : tone(aadhaarOut.status)} style={{ marginTop: 12 }}>
              {aadhaarOut.message}
            </Banner>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}

const styles = {
  badge: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.inkSoft,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
};
