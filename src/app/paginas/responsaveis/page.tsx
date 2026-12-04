import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Modal, FlatList, RefreshControl } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import instancia from '../../../service/api';

// Motorista responsável de cada rota no dia de execução: quem recebe as solicitações dos passageiros.
type Origem = 'MANUAL' | 'ROTATIVA' | 'JOINHA';
interface ItemResponsavel {
  rota: { id: number; ordem: string; nome: string; horario: string; tipo: 'ROTA_TARDE' | 'ROTA_MADRUGADA' };
  responsavel: { id: number; nome: string } | null;
  origem: Origem | null;
  daEscala: { id: number; nome: string; origem: Origem } | null;
}
interface MotoristaResumo { id: number; nome: string; ativo: boolean }

const DOURADO = '#D4AF37';
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ORIGEM: Record<Origem, { texto: string; cor: string }> = {
  MANUAL: { texto: 'Troca manual', cor: '#C62828' },
  ROTATIVA: { texto: 'Rotativa', cor: '#2E7D32' },
  JOINHA: { texto: 'Joinha', cor: '#1565C0' },
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const somarDias = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const hoje = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export default function ResponsaveisScreen() {
  const [data, setData] = useState<Date>(hoje());
  const [itens, setItens] = useState<ItemResponsavel[]>([]);
  const [motoristas, setMotoristas] = useState<MotoristaResumo[]>([]);
  const [rotaEmTroca, setRotaEmTroca] = useState<ItemResponsavel | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const avisarErro = (e: any, padrao: string) =>
    Alert.alert('Erro', e?.response?.data?.erro || e?.response?.data?.message || padrao);

  const carregar = useCallback(async (dia: Date) => {
    setCarregando(true);
    try {
      setItens((await instancia.get('/responsaveis', { params: { data: iso(dia) } })).data);
    } catch (e) { avisarErro(e, 'Não foi possível carregar os responsáveis.'); }
    finally { setCarregando(false); setAtualizando(false); }
  }, []);

  useEffect(() => { carregar(data); }, [data, carregar]);

  const abrirTroca = async (item: ItemResponsavel) => {
    try {
      if (motoristas.length === 0) {
        const lista: MotoristaResumo[] = (await instancia.get('/motoristas')).data;
        setMotoristas(lista.filter(m => m.ativo).sort((a, b) => a.nome.localeCompare(b.nome)));
      }
      setRotaEmTroca(item);
    } catch (e) { avisarErro(e, 'Não foi possível carregar os motoristas.'); }
  };

  const trocar = async (motorista: MotoristaResumo) => {
    if (!rotaEmTroca) return;
    try {
      const { data: lista } = await instancia.put('/responsaveis', { rotaId: rotaEmTroca.rota.id, motoristaId: motorista.id, data: iso(data) });
      setItens(lista);
      setRotaEmTroca(null);
    } catch (e) { avisarErro(e, 'Não foi possível trocar o motorista.'); }
  };

  const desfazer = (item: ItemResponsavel) => Alert.alert('Desfazer troca', `A ${item.rota.ordem} volta a seguir a escala neste dia?`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Desfazer', onPress: async () => {
      try { setItens((await instancia.delete(`/responsaveis/${item.rota.id}`, { params: { data: iso(data) } })).data); }
      catch (e) { avisarErro(e, 'Não foi possível desfazer.'); }
    } },
  ]);

  const cartao = (item: ItemResponsavel) => (
    <View key={item.rota.id} style={styles.linha}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rota}>{(item.rota.ordem || '').trim()} · {item.rota.horario}</Text>
        <Text style={styles.trajeto}>{item.rota.nome}</Text>
        <Text style={styles.motorista}>{item.responsavel ? item.responsavel.nome : 'Sem motorista'}</Text>
        {item.origem && <Text style={[styles.origem, { color: ORIGEM[item.origem].cor }]}>{ORIGEM[item.origem].texto}</Text>}
        {item.daEscala && <Text style={styles.trajeto}>Na escala: {item.daEscala.nome}</Text>}
      </View>
      <View style={styles.acoes}>
        <TouchableOpacity style={styles.botao} onPress={() => abrirTroca(item)}>
          <MaterialCommunityIcons name="account-switch" size={18} color="#FFF" />
          <Text style={styles.textoBotao}>Trocar</Text>
        </TouchableOpacity>
        {item.origem === 'MANUAL' && (
          <TouchableOpacity onPress={() => desfazer(item)}><Text style={styles.desfazer}>Desfazer</Text></TouchableOpacity>
        )}
      </View>
    </View>
  );

  const secao = (tipo: ItemResponsavel['rota']['tipo'], titulo: string) => {
    const doTurno = itens.filter(i => i.rota.tipo === tipo);
    return doTurno.length === 0 ? null : (
      <View style={styles.cartao}>
        <Text style={styles.bloco}>{titulo}</Text>
        {doTurno.map(cartao)}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={() => { setAtualizando(true); carregar(data); }} />}>
        <Text style={styles.titulo}>Responsáveis do dia</Text>
        <View style={styles.linhaDestaque} />
        <Text style={styles.nota}>Quem atende cada rota recebe as solicitações dos passageiros. Troca manual vale sobre qualquer escala.</Text>

        <View style={styles.navegacao}>
          <TouchableOpacity onPress={() => setData(somarDias(data, -1))}><MaterialCommunityIcons name="chevron-left" size={30} color="#111" /></TouchableOpacity>
          <Text style={styles.data}>Execução: {DIAS[data.getDay()]} {String(data.getDate()).padStart(2, '0')}/{String(data.getMonth() + 1).padStart(2, '0')}</Text>
          <TouchableOpacity onPress={() => setData(somarDias(data, 1))}><MaterialCommunityIcons name="chevron-right" size={30} color="#111" /></TouchableOpacity>
        </View>

        {carregando ? <ActivityIndicator style={{ marginTop: 30 }} color="#111" /> : (
          <>
            {secao('ROTA_TARDE', '🌅 Tarde')}
            {secao('ROTA_MADRUGADA', '🌌 Madrugada')}
            {itens.length === 0 && <Text style={styles.vazio}>Nenhuma rota cadastrada.</Text>}
          </>
        )}
      </ScrollView>

      <Modal visible={!!rotaEmTroca} transparent animationType="slide" onRequestClose={() => setRotaEmTroca(null)}>
        <View style={styles.fundoModal}>
          <View style={styles.modal}>
            <Text style={styles.bloco}>Quem assume a {rotaEmTroca?.rota.ordem}?</Text>
            <FlatList data={motoristas} keyExtractor={m => String(m.id)} style={{ maxHeight: 420 }}
              renderItem={({ item }) => (
                <TouchableOpacity style={styles.opcao} onPress={() => trocar(item)}>
                  <Text style={styles.motorista}>{item.nome}</Text>
                </TouchableOpacity>
              )} />
            <TouchableOpacity onPress={() => setRotaEmTroca(null)}><Text style={styles.cancelar}>Cancelar</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF' },
  titulo: { fontSize: 26, fontWeight: '700', color: '#111' },
  linhaDestaque: { height: 4, width: 45, marginTop: 12, marginBottom: 10, borderRadius: 10, backgroundColor: DOURADO },
  nota: { fontSize: 12, color: '#888' },
  navegacao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 14 },
  data: { fontSize: 16, fontWeight: '700', color: '#111' },
  cartao: { borderWidth: 1, borderColor: '#EEE', borderRadius: 12, padding: 14, marginBottom: 14 },
  bloco: { fontSize: 15, fontWeight: '700', color: '#111', marginBottom: 6 },
  linha: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#F2F2F2' },
  rota: { fontSize: 14, fontWeight: '700', color: '#111' },
  trajeto: { fontSize: 12, color: '#888', marginTop: 1 },
  motorista: { fontSize: 15, color: '#111', marginTop: 4 },
  origem: { fontSize: 11, fontWeight: '700', marginTop: 2, textTransform: 'uppercase' },
  acoes: { alignItems: 'flex-end', gap: 8 },
  botao: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#111', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  textoBotao: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  desfazer: { color: '#C62828', fontSize: 12, fontWeight: '700' },
  vazio: { textAlign: 'center', color: '#999', marginTop: 20 },
  fundoModal: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#FFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
  opcao: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F2F2F2' },
  cancelar: { textAlign: 'center', color: '#C62828', fontWeight: '700', marginTop: 14 },
});
