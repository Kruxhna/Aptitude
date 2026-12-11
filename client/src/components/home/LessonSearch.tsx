/**
 * LessonSearch.tsx
 * Local search sheet over the learner's cached (or freshly fetched) path nodes.
 * Selecting a result is handled by Home, which scrolls the map to that node.
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  Platform,
} from 'react-native';
import { PathNode, SkillCategory } from '../../api';
import { HOME_COLORS } from './homeTheme';

const SKILL_LABELS: Record<SkillCategory, string> = {
  SPATIAL: 'Spatial aptitude',
  QUANTITATIVE: 'Quantitative aptitude',
  VERBAL: 'Verbal aptitude',
  LOGICAL: 'Logical aptitude',
};

const sansFont = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'sans-serif',
});

export interface LessonSearchProps {
  visible: boolean;
  nodes: PathNode[];
  onClose: () => void;
  onSelect: (node: PathNode) => void;
}

function matches(node: PathNode, query: string): boolean {
  if (!query) return true;
  const haystack = `${node.topic} ${node.skill} ${SKILL_LABELS[node.skill] || ''} ${node.description || ''}`.toLowerCase();
  return haystack.includes(query.toLowerCase().trim());
}

export function LessonSearch({ visible, nodes, onClose, onSelect }: LessonSearchProps) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => nodes.filter((node) => matches(node, query)), [nodes, query]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      accessibilityViewIsModal={true}
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close lesson search">
        <Pressable style={styles.sheet} onPress={() => {}} accessible={false}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Find a lesson</Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close lesson search"
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            >
              <Text style={styles.closeText}>Done</Text>
            </Pressable>
          </View>

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search topics or skills"
            placeholderTextColor={HOME_COLORS.inkMuted}
            autoFocus
            returnKeyType="search"
            accessibilityLabel="Search lessons by topic or skill"
            style={styles.input}
          />

          <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
            {results.length === 0 ? (
              <Text style={styles.empty} accessibilityRole="text">
                No lessons match your search.
              </Text>
            ) : (
              results.map((node) => (
                <Pressable
                  key={node.id}
                  onPress={() => onSelect(node)}
                  accessibilityRole="button"
                  accessibilityLabel={`${node.topic}, ${SKILL_LABELS[node.skill] || node.skill}, ${node.state.toLowerCase()}`}
                  style={({ pressed }) => [styles.resultRow, pressed && styles.pressed]}
                >
                  <View style={styles.resultText}>
                    <Text style={styles.resultTopic}>{node.topic}</Text>
                    <Text style={styles.resultSkill}>
                      {SKILL_LABELS[node.skill] || node.skill}
                      {node.state === 'LOCKED' ? ' · Locked' : ''}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 18, 6, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: HOME_COLORS.cream,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '75%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontFamily: sansFont,
    fontSize: 22,
    fontWeight: '900',
    color: HOME_COLORS.ink,
  },
  closeButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },
  closeText: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '800',
    color: HOME_COLORS.deepTeal,
  },
  input: {
    fontFamily: sansFont,
    fontSize: 16,
    color: HOME_COLORS.ink,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: HOME_COLORS.creamMuted,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  results: {
    flexGrow: 0,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.creamMuted,
  },
  resultText: {
    flex: 1,
    minWidth: 0,
  },
  resultTopic: {
    fontFamily: sansFont,
    fontSize: 16,
    fontWeight: '800',
    color: HOME_COLORS.ink,
  },
  resultSkill: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '600',
    color: HOME_COLORS.inkMuted,
    marginTop: 2,
  },
  chevron: {
    fontSize: 22,
    color: HOME_COLORS.inkMuted,
    marginLeft: 10,
  },
  empty: {
    fontFamily: sansFont,
    fontSize: 15,
    color: HOME_COLORS.inkMuted,
    paddingVertical: 24,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});

export default LessonSearch;
