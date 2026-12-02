import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useApp } from '../state/AppStore';
import { radius, spacing } from '../theme';

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { palette } = useApp();
  return (
    <View
      style={[
        {
          backgroundColor: palette.surface,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: palette.border,
          padding: spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const { palette } = useApp();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: palette.text, fontSize: 15, fontWeight: '700' }}>{title}</Text>
        {subtitle ? (
          <Text style={{ color: palette.muted, fontSize: 11.5, marginTop: 2 }}>{subtitle}</Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  color,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  color?: string;
}) {
  const { palette } = useApp();
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: active ? palette.borderStrong : palette.border,
        backgroundColor: active ? palette.surfaceAlt2 : palette.surfaceAlt,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      {color ? (
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      ) : null}
      <Text style={{ color: active ? palette.text : palette.textDim, fontSize: 12.5 }}>{label}</Text>
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  loading?: boolean;
}) {
  const { palette } = useApp();
  const background =
    variant === 'primary' ? palette.accent : variant === 'danger' ? 'transparent' : palette.surfaceAlt;
  const color =
    variant === 'danger' ? palette.negative : variant === 'primary' ? palette.accentFg : palette.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={{
        backgroundColor: background,
        borderWidth: variant === 'primary' ? 0 : 1,
        borderColor: variant === 'danger' ? palette.negative : palette.border,
        paddingHorizontal: spacing.lg,
        paddingVertical: 11,
        borderRadius: radius.md,
        opacity: disabled ? 0.45 : 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
      }}
    >
      {loading ? <ActivityIndicator size="small" color={color} /> : null}
      <Text style={{ color, fontWeight: '600', fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}

export function ProgressBar({ value, tone = 'normal' }: { value: number; tone?: 'normal' | 'watch' | 'over' }) {
  const { palette } = useApp();
  const color = tone === 'over' ? palette.negative : tone === 'watch' ? palette.warning : palette.accent;
  return (
    <View style={{ height: 7, borderRadius: 99, backgroundColor: palette.surfaceAlt, overflow: 'hidden' }}>
      <View
        style={{
          width: `${Math.max(0, Math.min(100, value))}%`,
          height: '100%',
          borderRadius: 99,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

/** SVG donut for category share; deliberately dependency-light. */
export function Donut({
  data,
  size = 132,
  thickness = 16,
}: {
  data: Array<{ value: number; color: string }>;
  size?: number;
  thickness?: number;
}) {
  const { palette } = useApp();
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const radiusValue = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radiusValue;
  let offset = 0;

  return (
    <Svg width={size} height={size}>
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={radiusValue}
        stroke={palette.surfaceAlt}
        strokeWidth={thickness}
        fill="none"
      />
      {total > 0 &&
        data.map((item, index) => {
          const fraction = item.value / total;
          const dash = fraction * circumference;
          const element = (
            <Circle
              key={`${item.color}-${index}`}
              cx={size / 2}
              cy={size / 2}
              r={radiusValue}
              stroke={item.color}
              strokeWidth={thickness}
              fill="none"
              strokeDasharray={`${Math.max(dash - 2, 0)} ${circumference}`}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += dash;
          return element;
        })}
    </Svg>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  const { palette } = useApp();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xl, gap: 6 }}>
      <Text style={{ color: palette.textDim, fontWeight: '600', fontSize: 13.5 }}>{title}</Text>
      {body ? (
        <Text style={{ color: palette.muted, fontSize: 12, textAlign: 'center', maxWidth: 280 }}>{body}</Text>
      ) : null}
    </View>
  );
}

export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { palette } = useApp();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: palette.overlay, justifyContent: 'flex-end' }}>
        <View
          style={{
            backgroundColor: palette.surface,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            borderWidth: 1,
            borderColor: palette.border,
            maxHeight: '88%',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.lg }}>
            <Text style={{ color: palette.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}>
              <Text style={{ color: palette.muted, fontSize: 20 }}>×</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function Notice() {
  const { notice, clearNotice, palette } = useApp();
  if (!notice) return null;
  const color =
    notice.tone === 'error' ? palette.negative : notice.tone === 'success' ? palette.positive : palette.accent;
  return (
    <Pressable
      onPress={clearNotice}
      style={{
        marginHorizontal: spacing.lg,
        marginBottom: spacing.sm,
        padding: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: color,
        backgroundColor: palette.surface,
      }}
    >
      <Text style={{ color: palette.text, fontSize: 12.5 }}>{notice.message}</Text>
    </Pressable>
  );
}
