import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity, ActivityIndicator, Alert, RefreshControl, Modal } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import instancia from '../../../service/api';

// Tela dos sistemas de escala: liga/desliga joinha × rotativa e mostra/ajusta o rodízio do dia.
type Sistema = 'JOINHA' | 'ROTATIVA';
type Categoria = 'ROTA' | 'BACKUP' | 'BACKUP_PERMANENTE';

interface RotaResumo { id: number; ordem: string; nome: string; horario: string }
interface ItemEscala {
  posicao: number;
  categoria: Categoria;
  motorista: { id: number; nome: string; backupPermanente: boolean; podeFazerRota: boolean };
  rotaTarde: RotaResumo | null;
  rotaMadrugada: RotaResumo | null;
}

const DOURADO = '#D4AF37';
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const TITULOS: Record<Categoria, string> = { ROTA: 'Rota', BACKUP: 'Backup', BACKUP_PERMANENTE: 'Backup permanente' };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const somarDias = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const hoje = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const rotulo = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); const x = new Date(a, m - 1, d); return `${DIAS[x.getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
const textoRota = (r: RotaResumo | null) => r ? `${(r.ordem || '').trim()} ${r.horario || ''}`.trim() : null;

export default function EscalaRotativaScreen() {
  const [sistemas, setSistemas] = useState<Record<Sistema, boolean> | null>(null);
  const [data, setData] = useState<Date>(hoje());
  const [execucao, setExecucao] = useState<{ tarde: string | null; madrugada: string | null }>({ tarde: null, madrugada: null });
  const [itens, setItens] = useState<ItemEscala[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [ordemPermanente, setOrdemPermanente] = useState<{ dataBase: string } | null>(null);
  const [organizando, setOrganizando] = useState<{ id: number; nome: string }[] | null>(null);
  const [salvandoOrdem, setSalvandoOrdem] = useState(false);

  const avisarErro = (e: any, padrao: string) =>
    Alert.alert('Erro', e?.response?.data?.erro || e?.response?.data?.message || padrao);

  const carregar = useCallback(async (dia: Date) => {
    setCarregando(true);
    try {
      const [respSistemas, respEscala, respOrdem] = await Promise.all([
        instancia.get('/sistemas-escala'),
        instancia.get('/escala-rotativa', { params: { data: iso(dia) } }),
        instancia.get('/escala-rotativa/ordem'),
      ]);
      setSistemas(respSistemas.data);
      setOrdemPermanente(respOrdem.data || null);
      setItens(respEscala.data?.itens ?? []);
      setExecucao({ tarde: respEscala.data?.execucaoTarde ?? null, madrugada: respEscala.data?.execucaoMadrugada ?? null });
    } catch (e) {
      avisarErro(e, 'Não foi possível carregar a escala.');
    } finally {
      setCarregando(false);
      setAtualizando(false);
    }
  }, []);

  useEffect(() => { carregar(data); }, [data, carregar]);

  const alternarSistema = async (sistema: Sistema, ativo: boolean) => {
    try {
      const { data: estado } = await instancia.put(`/sistemas-escala/${sistema.toLowerCase()}`, { ativo });
      setSistemas(estado);
    } catch (e) { avisarErro(e, 'Não foi possível alterar o sistema.'); }
  };

  const alternarBackupPermanente = async (item: ItemEscala) => {
    try {
      await instancia.patch(`/motoristas/${item.motorista.id}/backup-permanente`, { backupPermanente: !item.motorista.backupPermanente });
      const { data: escala } = await instancia.post('/escala-rotativa/refazer', { data: iso(data) });
      setItens(escala.itens);
    } catch (e) { avisarErro(e, 'Não foi possível alterar o motorista.'); }
  };

  /** Abre o organizador com a ordem do rodízio deste dia. */
  const abrirOrganizador = () =>
    setOrganizando(itens.filter(i => i.categoria !== 'BACKUP_PERMANENTE').map(i => ({ id: i.motorista.id, nome: i.motorista.nome })));

  const moverNoOrganizador = (indice: number, destino: number) => setOrganizando(lista => {
    if (!lista || destino < 0 || destino >= lista.length) return lista;
    const nova = [...lista];
    const [item] = nova.splice(indice, 1);
    nova.splice(destino, 0, item);
    return nova;
  });

  /** Grava a ordem permanente: vale a partir deste dia e gira uma posição por dia. */
  const salvarOrdem = () => Alert.alert('Salvar escala permanente', `A partir de ${rotulo(iso(data))}, a escala começa nesta ordem e gira uma posição por dia (o 1º vira 2º e o último vira 1º). As escalas já geradas desse dia em diante serão refeitas.`, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Salvar', onPress: async () => {
      if (!organizando) return;
      setSalvandoOrdem(true);
      try {
        const { data: escala } = await instancia.put('/escala-rotativa/ordem', { data: iso(data), motoristaIds: organizando.map(m => m.id) });
        setItens(escala.itens);
        setOrdemPermanente({ dataBase: iso(data) });
        setOrganizando(null);
      } catch (e) { avisarErro(e, 'Não foi possível salvar a ordem.'); }
      finally { setSalvandoOrdem(false); }
    } },
  ]);

  /** Reatribui as rotas do dia mantendo a ordem (ex.: depois de mudar rotas ou motoristas). */
  const refazer = () => Alert.alert('Reatribuir rotas', 'Distribuir de novo as rotas deste dia, mantendo a ordem da escala?', [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Reatribuir', onPress: async () => {
      try { setItens((await instancia.post('/escala-rotativa/refazer', { data: iso(data) })).data.itens); }
      catch (e) { avisarErro(e, 'Não foi possível reatribuir as rotas.'); }
    } },
  ]);

  // Android mostra no máximo 3 botões no alerta: para cancelar, toque fora dele.
  const publicar = () => Alert.alert('Publicar no grupo', 'O que enviar no grupo dos motoristas? (toque fora para cancelar)', [
    { text: 'Escala', onPress: () => enviar('escala') },
    { text: 'Lista da tarde', onPress: () => enviar('tarde') },
    { text: 'Lista da madrugada', onPress: () => enviar('madrugada') },
  ], { cancelable: true });

  const enviar = async (turno: 'escala' | 'tarde' | 'madrugada') => {
    try { await instancia.post('/escala-rotativa/publicar', { data: iso(data), turno }); Alert.alert('Pronto', 'Mensagem enviada no grupo.'); }
    catch (e) { avisarErro(e, 'Não foi possível enviar.'); }
  };

  const doRodizio = itens.filter(i => i.categoria !== 'BACKUP_PERMANENTE');

  const linha = (item: ItemEscala) => {
    const rotas = [
      execucao.tarde && item.rotaTarde ? `Tarde: ${textoRota(item.rotaTarde)}` : null,
      execucao.madrugada && item.rotaMadrugada ? `Madrugada: ${textoRota(item.rotaMadrugada)}` : null,
    ].filter(Boolean);
    return (
      <View key={item.motorista.id} style={styles.linha}>
        <Text style={styles.posicao}>{item.categoria === 'BACKUP_PERMANENTE' ? '•' : item.posicao}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.nome}>{item.motorista.nome}</Text>
          {rotas.length > 0 && <Text style={styles.rota}>{rotas.join(' · ')}</Text>}
        </View>
        <TouchableOpacity onPress={() => alternarBackupPermanente(item)} style={styles.escudo}>
          <MaterialCommunityIcons name={item.motorista.backupPermanente ? 'shield-check' : 'shield-outline'} size={22} color={item.motorista.backupPermanente ? DOURADO : '#BBB'} />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={atualizando} onRefresh={() => { setAtualizando(true); carregar(data); }} />}>
      <Text style={styles.titulo}>Sistemas de escala</Text>
      <View style={styles.linhaDestaque} />

      <View style={styles.cartao}>
        {(['JOINHA', 'ROTATIVA'] as Sistema[]).map(sistema => (
          <View key={sistema} style={styles.sistema}>
            <View style={{ flex: 1 }}>
              <Text style={styles.nomeSistema}>{sistema === 'JOINHA' ? 'Escala por joinhas' : 'Escala rotativa'}</Text>
              <Text style={styles.descricao}>{sistema === 'JOINHA' ? '👍 no grupo, escala às 20:25' : 'Rodízio diário: escala 09h00 · lista da tarde 10h00 · da madrugada 16h00'}</Text>
            </View>
            <Switch value={!!sistemas?.[sistema]} onValueChange={v => alternarSistema(sistema, v)} disabled={!sistemas}
              trackColor={{ true: '#111', false: '#DDD' }} thumbColor={sistemas?.[sistema] ? DOURADO : '#FFF'} />
          </View>
        ))}
        <Text style={styles.nota}>Cada sistema fica como você deixar até ser mudado de novo, aqui ou no grupo com @sistema.</Text>
      </View>

      <View style={styles.navegacao}>
        <TouchableOpacity onPress={() => setData(somarDias(data, -1))}><MaterialCommunityIcons name="chevron-left" size={30} color="#111" /></TouchableOpacity>
        <Text style={styles.data}>Escala de {DIAS[data.getDay()]} {String(data.getDate()).padStart(2, '0')}/{String(data.getMonth() + 1).padStart(2, '0')}</Text>
        <TouchableOpacity onPress={() => setData(somarDias(data, 1))}><MaterialCommunityIcons name="chevron-right" size={30} color="#111" /></TouchableOpacity>
      </View>
      {!carregando && (
        <View style={styles.execucao}>
          {execucao.tarde && <Text style={styles.descricao}>🌅 Execução: Tarde de {rotulo(execucao.tarde)}</Text>}
          {execucao.madrugada && <Text style={styles.descricao}>🌌 Execução: Madrugada de {rotulo(execucao.madrugada)}</Text>}
          {!execucao.tarde && !execucao.madrugada && <Text style={styles.descricao}>Sem rotas cadastradas: nenhuma execução.</Text>}
        </View>
      )}

      {carregando ? <ActivityIndicator style={{ marginTop: 30 }} color="#111" /> : (
        (['ROTA', 'BACKUP', 'BACKUP_PERMANENTE'] as Categoria[]).map(categoria => {
          const doBloco = itens.filter(i => i.categoria === categoria);
          if (doBloco.length === 0) return null;
          return (
            <View key={categoria} style={styles.cartao}>
              <Text style={styles.bloco}>{TITULOS[categoria]} ({doBloco.length})</Text>
              {doBloco.map(linha)}
            </View>
          );
        })
      )}
      {!carregando && itens.length === 0 && <Text style={styles.vazio}>Nenhum motorista ativo que possa fazer rota.</Text>}

      <Text style={styles.nota}>
        {ordemPermanente
          ? `Escala permanente salva a partir de ${rotulo(ordemPermanente.dataBase)}: o rodízio gira todo dia em cima dela.`
          : 'Ainda sem escala permanente: toque em "Organizar escala" para definir a ordem.'}
        {' '}🛡️ liga/desliga o backup permanente. Só entram motoristas ativos que podem fazer rota.
      </Text>

      <TouchableOpacity style={[styles.botao, { marginTop: 16 }]} onPress={abrirOrganizador} disabled={doRodizio.length === 0}>
        <Text style={styles.textoBotao}>Organizar escala</Text>
      </TouchableOpacity>

      <View style={styles.botoes}>
        <TouchableOpacity style={[styles.botao, styles.botaoSecundario]} onPress={refazer}>
          <Text style={styles.textoBotaoSecundario}>Reatribuir rotas</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.botao} onPress={publicar}>
          <Text style={styles.textoBotao}>Publicar no grupo</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={!!organizando} transparent animationType="slide" onRequestClose={() => setOrganizando(null)}>
        <View style={styles.fundoModal}>
          <View style={styles.modal}>
            <Text style={styles.bloco}>Organizar escala — {rotulo(iso(data))}</Text>
            <Text style={styles.nota}>Coloque na ordem que deve valer neste dia. Depois, a escala gira uma posição por dia. Os primeiros fazem as rotas; os demais ficam no backup.</Text>
            <ScrollView style={{ maxHeight: 440, marginTop: 8 }}>
              {(organizando || []).map((m, i) => (
                <View key={m.id} style={styles.linha}>
                  <Text style={styles.posicao}>{i + 1}</Text>
                  <Text style={[styles.nome, { flex: 1 }]}>{m.nome}</Text>
                  <TouchableOpacity onPress={() => moverNoOrganizador(i, 0)} style={styles.seta}><MaterialCommunityIcons name="arrow-collapse-up" size={20} color="#666" /></TouchableOpacity>
                  <TouchableOpacity onPress={() => moverNoOrganizador(i, i - 1)} style={styles.seta}><MaterialCommunityIcons name="chevron-up" size={24} color="#111" /></TouchableOpacity>
                  <TouchableOpacity onPress={() => moverNoOrganizador(i, i + 1)} style={styles.seta}><MaterialCommunityIcons name="chevron-down" size={24} color="#111" /></TouchableOpacity>
                  <TouchableOpacity onPress={() => moverNoOrganizador(i, (organizando || []).length - 1)} style={styles.seta}><MaterialCommunityIcons name="arrow-collapse-down" size={20} color="#666" /></TouchableOpacity>
                </View>
              ))}
            </ScrollView>
            <View style={styles.botoes}>
              <TouchableOpacity style={[styles.botao, styles.botaoSecundario]} onPress={() => setOrganizando(null)}>
                <Text style={styles.textoBotaoSecundario}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.botao} onPress={salvarOrdem} disabled={salvandoOrdem}>
                {salvandoOrdem ? <ActivityIndicator color="#FFF" /> : <Text style={styles.textoBotao}>Salvar permanente</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF' },
  titulo: { fontSize: 26, fontWeight: '700', color: '#111' },
  linhaDestaque: { height: 4, width: 45, marginTop: 12, marginBottom: 16, borderRadius: 10, backgroundColor: DOURADO },
  cartao: { borderWidth: 1, borderColor: '#EEE', borderRadius: 12, padding: 14, marginBottom: 14 },
  sistema: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  nomeSistema: { fontSize: 15, fontWeight: '600', color: '#111' },
  descricao: { fontSize: 12, color: '#777', marginTop: 2 },
  nota: { fontSize: 12, color: '#888', marginTop: 6 },
  navegacao: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 10 },
  data: { fontSize: 17, fontWeight: '700', color: '#111' },
  execucao: { marginBottom: 12, alignItems: 'center', gap: 2 },
  bloco: { fontSize: 14, fontWeight: '700', color: '#111', marginBottom: 6 },
  linha: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#F2F2F2' },
  posicao: { width: 28, fontSize: 15, fontWeight: '700', color: DOURADO },
  nome: { fontSize: 15, color: '#111' },
  rota: { fontSize: 12, color: '#777', marginTop: 2 },
  seta: { paddingHorizontal: 5, paddingVertical: 2 },
  fundoModal: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#FFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
  escudo: { padding: 4 },
  vazio: { textAlign: 'center', color: '#999', marginTop: 20 },
  botoes: { flexDirection: 'row', gap: 10, marginTop: 16 },
  botao: { flex: 1, backgroundColor: '#111', borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  textoBotao: { color: '#FFF', fontWeight: '700' },
  botaoSecundario: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#111' },
  textoBotaoSecundario: { color: '#111', fontWeight: '700' },
});
