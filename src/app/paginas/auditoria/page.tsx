import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl, ScrollView } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import instancia from '../../../service/api';

// Tela do microsservico de auditoria (GET /auditoria/resumo e /auditoria/eventos via Nginx).
interface EventoAuditoria {
  id: string;
  tipo: string;
  origem: string;
  ocorridoEm: string;
  recebidoEm: string;
  dados: unknown;
}

interface ResumoPorTipo {
  tipo: string;
  total: number;
  ultimoEm: string | null;
}

const TAMANHO_PAGINA = 20;
const DOURADO = '#D4AF37';

const ROTULOS: Record<string, string> = {
  rota: 'Rota', empresa: 'Empresa', motorista: 'Motorista', passageiro: 'Passageiro',
  escala: 'Escala', solicitacao: 'Solicitação', usuario: 'Usuário',
};

function descreverTipo(tipo: string): string {
  // moove.rota.alterada -> "Rota alterada"
  const [, entidade = '', acao = ''] = tipo.split('.');
  const nome = ROTULOS[entidade] || entidade;
  return `${nome} ${acao}`.trim();
}

function formatarData(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR');
}

export default function AuditoriaScreen() {
  const [resumo, setResumo] = useState<ResumoPorTipo[]>([]);
  const [eventos, setEventos] = useState<EventoAuditoria[]>([]);
  const [tipoFiltro, setTipoFiltro] = useState<string | undefined>(undefined);
  const [pagina, setPagina] = useState(1);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null);

  const carregar = useCallback(async (paginaAlvo: number, tipo?: string) => {
    setCarregando(true);
    setErro(null);
    try {
      const params: Record<string, string | number> = { pagina: paginaAlvo, tamanho: TAMANHO_PAGINA };
      if (tipo) params.tipo = tipo;
      const [respEventos, respResumo] = await Promise.all([
        instancia.get('/auditoria/eventos', { params }),
        paginaAlvo === 1 ? instancia.get('/auditoria/resumo') : Promise.resolve(null),
      ]);
      const itens: EventoAuditoria[] = respEventos.data?.itens ?? [];
      setTotal(respEventos.data?.total ?? 0);
      setEventos(atual => (paginaAlvo === 1 ? itens : [...atual, ...itens]));
      setPagina(paginaAlvo);
      if (respResumo) setResumo(respResumo.data?.porTipo ?? []);
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 401) setErro('Sessão expirada. Saia e entre novamente no app.');
      else if (status === 502 || status === 503) setErro('O serviço de auditoria está fora do ar. Verifique o container "auditoria".');
      else setErro('Não foi possível carregar a auditoria.');
    } finally {
      setCarregando(false);
      setAtualizando(false);
    }
  }, []);

  useEffect(() => { carregar(1, tipoFiltro); }, [carregar, tipoFiltro]);

  const atualizar = () => { setAtualizando(true); carregar(1, tipoFiltro); };
  const carregarMais = () => {
    if (!carregando && eventos.length < total) carregar(pagina + 1, tipoFiltro);
  };
  const totalGeral = resumo.reduce((soma, r) => soma + r.total, 0);

  const renderEvento = ({ item }: { item: EventoAuditoria }) => {
    const aberto = expandido === item.id;
    return (
      <TouchableOpacity style={styles.card} onPress={() => setExpandido(aberto ? null : item.id)} activeOpacity={0.8}>
        <View style={styles.cardTopo}>
          <MaterialCommunityIcons name="history" size={20} color={DOURADO} />
          <Text style={styles.cardTitulo}>{descreverTipo(item.tipo)}</Text>
          <MaterialCommunityIcons name={aberto ? 'chevron-up' : 'chevron-down'} size={20} color="#999" />
        </View>
        <Text style={styles.cardInfo}>{formatarData(item.ocorridoEm)} · origem: {item.origem}</Text>
        <Text style={styles.cardTipo}>{item.tipo}</Text>
        {aberto && (
          <View style={styles.dados}>
            <Text style={styles.dadosTexto}>{JSON.stringify(item.dados, null, 2)}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const cabecalho = (
    <View>
      <View style={styles.headerSection}>
        <Text style={styles.header}>Auditoria</Text>
        <Text style={styles.subHeader}>{totalGeral} evento(s) registrados pelo microsserviço</Text>
        <View style={styles.linhaDestaque} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <TouchableOpacity style={[styles.chip, !tipoFiltro && styles.chipAtivo]} onPress={() => setTipoFiltro(undefined)}>
          <Text style={[styles.chipTexto, !tipoFiltro && styles.chipTextoAtivo]}>Todos ({totalGeral})</Text>
        </TouchableOpacity>
        {resumo.map(r => (
          <TouchableOpacity key={r.tipo} style={[styles.chip, tipoFiltro === r.tipo && styles.chipAtivo]} onPress={() => setTipoFiltro(r.tipo)}>
            <Text style={[styles.chipTexto, tipoFiltro === r.tipo && styles.chipTextoAtivo]}>{descreverTipo(r.tipo)} ({r.total})</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      {erro && <Text style={styles.erro}>{erro}</Text>}
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={eventos}
        keyExtractor={item => item.id}
        renderItem={renderEvento}
        ListHeaderComponent={cabecalho}
        ListEmptyComponent={!carregando && !erro ? <Text style={styles.vazio}>Nenhum evento registrado ainda.</Text> : undefined}
        ListFooterComponent={carregando && !atualizando ? <ActivityIndicator style={{ marginVertical: 20 }} color="#111" /> : undefined}
        onEndReached={carregarMais}
        onEndReachedThreshold={0.3}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={atualizar} />}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF' },
  headerSection: { paddingTop: 20, marginBottom: 10 },
  header: { fontSize: 26, fontWeight: '700', color: '#111' },
  subHeader: { fontSize: 13, color: '#777', marginTop: 4 },
  linhaDestaque: { height: 4, width: 45, marginTop: 12, borderRadius: 10, backgroundColor: DOURADO },
  chips: { paddingVertical: 12, gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: '#DDD', backgroundColor: '#FAFAFA' },
  chipAtivo: { backgroundColor: '#111', borderColor: '#111' },
  chipTexto: { fontSize: 12, color: '#444' },
  chipTextoAtivo: { color: '#FFF', fontWeight: '600' },
  card: { backgroundColor: '#FFF', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#EEE', elevation: 1 },
  cardTopo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitulo: { flex: 1, fontSize: 15, fontWeight: '600', color: '#111' },
  cardInfo: { fontSize: 12, color: '#666', marginTop: 6 },
  cardTipo: { fontSize: 11, color: '#AAA', marginTop: 2 },
  dados: { marginTop: 10, backgroundColor: '#F5F5F5', borderRadius: 8, padding: 10 },
  dadosTexto: { fontFamily: 'monospace', fontSize: 11, color: '#333' },
  erro: { color: '#C62828', marginVertical: 10, fontSize: 13 },
  vazio: { textAlign: 'center', color: '#999', marginTop: 40 },
});
