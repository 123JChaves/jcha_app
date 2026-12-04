import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Modal, FlatList, RefreshControl } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import instancia from '../../../service/api';

// Corridas pedidas pelos passageiros e o split: liberar, entregar a outro motorista e bloquear aceite.
type Situacao = 'NORMAL' | 'DISPONIVEL' | 'ASSUMIDA';
interface Corrida {
  id: number;
  dataViagem: string;
  tipoTurno: 'IDA' | 'VOLTA';
  horarioDesejado: string | null;
  situacao: Situacao;
  passageiro: { id: number; nome: string; endereco: string | null };
  rota: { id: number; ordem: string; nome: string; tipo: string } | null;
  motorista: { id: number; nome: string } | null;
  origemDoMotorista: 'SPLIT' | 'MANUAL' | 'ROTATIVA' | 'JOINHA' | null;
  confirmada: boolean;
}
interface RotaLiberada {
  rota: { id: number; ordem: string; nome: string; tipo: string };
  dataViagem: string;
  tipoTurno: 'IDA' | 'VOLTA';
  situacao: 'LIBERADA' | 'ASSUMIDA';
  assumidaPor: { id: number; nome: string } | null;
  pedidosEsperando: number;
}
interface MotoristaResumo { id: number; nome: string; ativo: boolean }

const DOURADO = '#D4AF37';
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const SITUACAO: Record<Situacao, { texto: string; cor: string }> = {
  NORMAL: { texto: 'Responsável da rota', cor: '#1565C0' },
  DISPONIVEL: { texto: 'Disponível', cor: '#E65100' },
  ASSUMIDA: { texto: 'Assumida (split)', cor: '#2E7D32' },
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const somarDias = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const hoje = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const horario = (h: string | null) => (h ? h.replace(':', 'h') : '');

export default function CorridasScreen() {
  const [data, setData] = useState<Date>(hoje());
  const [corridas, setCorridas] = useState<Corrida[]>([]);
  const [motoristas, setMotoristas] = useState<MotoristaResumo[]>([]);
  const [emAtribuicao, setEmAtribuicao] = useState<Corrida | null>(null);
  const [rotasLiberadas, setRotasLiberadas] = useState<RotaLiberada[]>([]);
  const [rotaEmAtribuicao, setRotaEmAtribuicao] = useState<RotaLiberada | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  const avisarErro = (e: any, padrao: string) =>
    Alert.alert('Erro', e?.response?.data?.erro || e?.response?.data?.message || padrao);

  const carregar = useCallback(async (dia: Date) => {
    setCarregando(true);
    try {
      const [lista, rotasDoDia] = await Promise.all([
        instancia.get('/corridas', { params: { data: iso(dia) } }),
        instancia.get('/corridas/rotas-liberadas', { params: { data: iso(dia) } }),
      ]);
      setCorridas(lista.data);
      setRotasLiberadas(rotasDoDia.data);
    } catch (e) { avisarErro(e, 'Não foi possível carregar as corridas.'); }
    finally { setCarregando(false); setAtualizando(false); }
  }, []);

  useEffect(() => { carregar(data); }, [data, carregar]);

  const substituir = (atualizada: Corrida) => setCorridas(lista => lista.map(c => (c.id === atualizada.id ? atualizada : c)));

  const confirmar = (titulo: string, texto: string, rota: string, erro: string) => (corrida: Corrida) =>
    Alert.alert(titulo, texto.replace('{id}', String(corrida.id)).replace('{nome}', corrida.passageiro.nome), [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Confirmar', onPress: async () => {
        try { substituir((await instancia.post(`/corridas/${corrida.id}/${rota}`)).data); }
        catch (e) { avisarErro(e, erro); }
      } },
    ]);

  const liberar = confirmar('Liberar corrida', 'A corrida #{id} ({nome}) fica disponível para qualquer motorista assumir.', 'liberar', 'Não foi possível liberar.');
  const bloquear = confirmar('Bloquear aceite', 'Desfazer o aceite da corrida #{id}? Ela volta a ficar disponível e esse motorista não poderá reassumi-la.', 'bloquear-aceite', 'Não foi possível bloquear o aceite.');

  const carregarMotoristas = async () => {
    if (motoristas.length > 0) return;
    const lista: MotoristaResumo[] = (await instancia.get('/motoristas')).data;
    setMotoristas(lista.filter(m => m.ativo).sort((a, b) => a.nome.localeCompare(b.nome)));
  };

  const abrirAtribuicao = async (corrida: Corrida) => {
    try { await carregarMotoristas(); setEmAtribuicao(corrida); }
    catch (e) { avisarErro(e, 'Não foi possível carregar os motoristas.'); }
  };

  const abrirAtribuicaoDaRota = async (rota: RotaLiberada) => {
    try { await carregarMotoristas(); setRotaEmAtribuicao(rota); }
    catch (e) { avisarErro(e, 'Não foi possível carregar os motoristas.'); }
  };

  const atribuir = async (motorista: MotoristaResumo) => {
    try {
      if (emAtribuicao) {
        substituir((await instancia.post(`/corridas/${emAtribuicao.id}/assumir`, { motoristaId: motorista.id })).data);
        setEmAtribuicao(null);
      } else if (rotaEmAtribuicao) {
        await instancia.post('/corridas/rotas/assumir', {
          rotaId: rotaEmAtribuicao.rota.id, data: rotaEmAtribuicao.dataViagem, tipoTurno: rotaEmAtribuicao.tipoTurno, motoristaId: motorista.id,
        });
        setRotaEmAtribuicao(null);
        carregar(data);
      }
    } catch (e) { avisarErro(e, 'Não foi possível atribuir.'); }
  };

  const fecharAtribuicao = () => { setEmAtribuicao(null); setRotaEmAtribuicao(null); };

  const cartao = (c: Corrida) => (
    <View key={c.id} style={styles.linha}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rota}>#{c.id} · {c.passageiro.nome}</Text>
        <Text style={styles.trajeto}>
          {c.tipoTurno}{c.horarioDesejado ? ` · chegada ${horario(c.horarioDesejado)}` : ''} · {c.rota ? (c.rota.ordem || '').trim() : 'sem rota'}
        </Text>
        {c.passageiro.endereco && <Text style={styles.trajeto}>{c.passageiro.endereco}</Text>}
        <Text style={styles.motorista}>{c.motorista ? c.motorista.nome : 'Sem motorista'}{c.motorista && (c.confirmada ? '  ✅ confirmou' : '  ⏳ não confirmou')}</Text>
        <Text style={[styles.origem, { color: SITUACAO[c.situacao].cor }]}>{SITUACAO[c.situacao].texto}</Text>
      </View>
      <View style={styles.acoes}>
        {c.situacao !== 'DISPONIVEL' && (
          <TouchableOpacity style={styles.botao} onPress={() => liberar(c)}>
            <MaterialCommunityIcons name="hand-extended" size={16} color="#FFF" />
            <Text style={styles.textoBotao}>Liberar</Text>
          </TouchableOpacity>
        )}
        {c.situacao === 'DISPONIVEL' && (
          <TouchableOpacity style={styles.botao} onPress={() => abrirAtribuicao(c)}>
            <MaterialCommunityIcons name="account-arrow-right" size={16} color="#FFF" />
            <Text style={styles.textoBotao}>Atribuir</Text>
          </TouchableOpacity>
        )}
        {c.situacao === 'ASSUMIDA' && (
          <TouchableOpacity onPress={() => bloquear(c)}><Text style={styles.bloquear}>Bloquear aceite</Text></TouchableOpacity>
        )}
      </View>
    </View>
  );

  const secao = (turno: Corrida['tipoTurno'], titulo: string) => {
    const doTurno = corridas.filter(c => c.tipoTurno === turno);
    return doTurno.length === 0 ? null : (
      <View style={styles.cartao}>
        <Text style={styles.bloco}>{titulo} ({doTurno.length})</Text>
        {doTurno.map(cartao)}
      </View>
    );
  };

  const disponiveis = corridas.filter(c => c.situacao === 'DISPONIVEL').length;

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={atualizando} onRefresh={() => { setAtualizando(true); carregar(data); }} />}>
        <Text style={styles.titulo}>Corridas</Text>
        <View style={styles.linhaDestaque} />
        <Text style={styles.nota}>Pedidos dos passageiros. Corrida liberada fica disponível: o primeiro motorista que assumir leva.</Text>

        <View style={styles.navegacao}>
          <TouchableOpacity onPress={() => setData(somarDias(data, -1))}><MaterialCommunityIcons name="chevron-left" size={30} color="#111" /></TouchableOpacity>
          <Text style={styles.data}>{DIAS[data.getDay()]} {String(data.getDate()).padStart(2, '0')}/{String(data.getMonth() + 1).padStart(2, '0')}</Text>
          <TouchableOpacity onPress={() => setData(somarDias(data, 1))}><MaterialCommunityIcons name="chevron-right" size={30} color="#111" /></TouchableOpacity>
        </View>

        {disponiveis > 0 && <Text style={styles.alerta}>🆓 {disponiveis} corrida(s) aguardando motorista</Text>}

        {rotasLiberadas.length > 0 && (
          <View style={styles.cartao}>
            <Text style={styles.bloco}>🔓 Rotas liberadas</Text>
            {rotasLiberadas.map(r => (
              <View key={`${r.rota.id}-${r.tipoTurno}`} style={styles.linha}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rota}>{(r.rota.ordem || '').trim()} · {r.tipoTurno}</Text>
                  <Text style={styles.trajeto}>{r.rota.nome}</Text>
                  <Text style={[styles.origem, { color: r.assumidaPor ? '#2E7D32' : '#E65100' }]}>
                    {r.assumidaPor ? `Assumida por ${r.assumidaPor.nome}` : `Sem motorista · ${r.pedidosEsperando} pedido(s) esperando`}
                  </Text>
                </View>
                {!r.assumidaPor && (
                  <TouchableOpacity style={styles.botao} onPress={() => abrirAtribuicaoDaRota(r)}>
                    <MaterialCommunityIcons name="account-arrow-right" size={16} color="#FFF" />
                    <Text style={styles.textoBotao}>Atribuir rota</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        )}

        {carregando ? <ActivityIndicator style={{ marginTop: 30 }} color="#111" /> : (
          <>
            {secao('IDA', '🚐 Ida')}
            {secao('VOLTA', '🏠 Volta')}
            {corridas.length === 0 && <Text style={styles.vazio}>Nenhuma corrida pedida para este dia.</Text>}
          </>
        )}
      </ScrollView>

      <Modal visible={!!emAtribuicao || !!rotaEmAtribuicao} transparent animationType="slide" onRequestClose={fecharAtribuicao}>
        <View style={styles.fundoModal}>
          <View style={styles.modal}>
            <Text style={styles.bloco}>{rotaEmAtribuicao ? `Quem assume a ${(rotaEmAtribuicao.rota.ordem || '').trim()}?` : `Quem assume a corrida #${emAtribuicao?.id}?`}</Text>
            <FlatList data={motoristas} keyExtractor={m => String(m.id)} style={{ maxHeight: 420 }}
              renderItem={({ item }) => (
                <TouchableOpacity style={styles.opcao} onPress={() => atribuir(item)}>
                  <Text style={styles.motorista}>{item.nome}</Text>
                </TouchableOpacity>
              )} />
            <TouchableOpacity onPress={fecharAtribuicao}><Text style={styles.cancelar}>Cancelar</Text></TouchableOpacity>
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
  alerta: { backgroundColor: '#FFF3E0', color: '#E65100', fontWeight: '700', padding: 10, borderRadius: 8, marginBottom: 12 },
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
  bloquear: { color: '#C62828', fontSize: 12, fontWeight: '700' },
  vazio: { textAlign: 'center', color: '#999', marginTop: 20 },
  fundoModal: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#FFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
  opcao: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F2F2F2' },
  cancelar: { textAlign: 'center', color: '#C62828', fontWeight: '700', marginTop: 14 },
});
