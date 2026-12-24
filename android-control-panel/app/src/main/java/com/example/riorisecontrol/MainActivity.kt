package com.example.riorisecontrol

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Bg = Color(0xFF10151D)
private val Panel = Color(0xFF1B2430)
private val Green = Color(0xFF39D98A)

class MainActivity : ComponentActivity() {
    private fun connectionStatus(): String {
        val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = manager.activeNetwork ?: return "Sem conexão ativa"
        val capabilities = manager.getNetworkCapabilities(network)
            ?: return "Conexão indisponível"
        return when {
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Conectado via Wi-Fi"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Conectado via dados móveis"
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Conectado via Ethernet"
            else -> "Conectado (tipo de rede desconhecido)"
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("control_settings", MODE_PRIVATE)
        setContent {
            val labels = listOf(
                "Lembretes de tarefas próprias",
                "Alertas de segurança da conta",
                "Avisos de conexão instável"
            )
            val states = remember {
                mutableStateListOf<Boolean>().apply {
                    labels.indices.forEach { add(prefs.getBoolean("option_$it", false)) }
                }
            }
            var overlayStatus by remember { mutableStateOf("Painel flutuante desligado") }
            var networkStatus by remember { mutableStateOf("Toque em verificar para testar a conexão") }
            var deliveryActive by remember { mutableStateOf(prefs.getBoolean("delivery_active", false)) }
            var deliveryCount by remember { mutableIntStateOf(prefs.getInt("delivery_count", 0)) }

            MaterialTheme(colorScheme = darkColorScheme(
                background = Bg, surface = Panel, primary = Green,
                onBackground = Color.White, onSurface = Color.White
            )) {
                Column(
                    Modifier.fillMaxSize().background(Bg).verticalScroll(rememberScrollState()).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text("RIO RISE", color = Color.White, fontSize = 25.sp,
                                fontWeight = FontWeight.Black)
                            Text("CONTROL PANEL", color = Green, fontSize = 12.sp,
                                fontWeight = FontWeight.Bold)
                        }
                        Surface(color = Color(0xFF173B2D), shape = RoundedCornerShape(50)) {
                            Text("V1.3", Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                                color = Green, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    Surface(color = Panel, shape = RoundedCornerShape(15.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(9.dp)) {
                            Text("MODO ENTREGADOR", color = Green, fontWeight = FontWeight.Bold,
                                fontSize = 13.sp)
                            Text("Acompanhe suas entregas manualmente. O painel não executa ações dentro do jogo.",
                                color = Color(0xFFB7C2D0), fontSize = 12.sp)
                            Text("Entregas concluídas nesta sessão: $deliveryCount",
                                color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (deliveryActive) "Status: entrega em andamento"
                                else "Status: aguardando próxima entrega",
                                color = if (deliveryActive) Green else Color(0xFFB7C2D0),
                                fontSize = 12.sp
                            )
                            if (!deliveryActive) {
                                Button(onClick = {
                                    deliveryActive = true
                                    prefs.edit().putBoolean("delivery_active", true).apply()
                                }, modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(containerColor = Green)) {
                                    Text("Iniciar acompanhamento", color = Color(0xFF07130D))
                                }
                            } else {
                                Button(onClick = {
                                    deliveryActive = false
                                    deliveryCount += 1
                                    prefs.edit().putBoolean("delivery_active", false)
                                        .putInt("delivery_count", deliveryCount).apply()
                                }, modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(containerColor = Green)) {
                                    Text("Confirmar entrega concluída", color = Color(0xFF07130D))
                                }
                            }
                            OutlinedButton(onClick = {
                                deliveryActive = false
                                deliveryCount = 0
                                prefs.edit().putBoolean("delivery_active", false)
                                    .putInt("delivery_count", 0).apply()
                            }, modifier = Modifier.fillMaxWidth()) {
                                Text("Reiniciar contador")
                            }
                        }
                    }

                    Text("PREFERÊNCIAS DO APLICATIVO", color = Color(0xFF9AA8B8),
                        fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    labels.forEachIndexed { index, label ->
                        Surface(color = Panel, shape = RoundedCornerShape(15.dp)) {
                            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically) {
                                Text(label, Modifier.weight(1f), color = Color.White, fontSize = 13.sp)
                                Switch(checked = states[index], onCheckedChange = {
                                    states[index] = it
                                    prefs.edit().putBoolean("option_$index", it).apply()
                                })
                            }
                        }
                    }
                    Surface(color = Panel, shape = RoundedCornerShape(15.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("MONITOR DE CONEXÃO", color = Green, fontWeight = FontWeight.Bold,
                                fontSize = 12.sp)
                            Text(networkStatus, color = Color(0xFFB7C2D0), fontSize = 12.sp)
                            Button(onClick = { networkStatus = connectionStatus() },
                                colors = ButtonDefaults.buttonColors(containerColor = Green)) {
                                Text("Verificar conexão", color = Color(0xFF07130D))
                            }
                        }
                    }
                    Surface(color = Panel, shape = RoundedCornerShape(15.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("PAINEL FLUTUANTE", color = Green, fontWeight = FontWeight.Bold,
                                fontSize = 12.sp)
                            Text(overlayStatus, color = Color(0xFFB7C2D0), fontSize = 12.sp)
                            Button(onClick = {
                                if (Settings.canDrawOverlays(this@MainActivity)) {
                                    startService(Intent(this@MainActivity, FloatingPanelService::class.java))
                                    overlayStatus = "Bolha flutuante iniciada"
                                } else {
                                    startActivity(Intent(
                                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                        Uri.parse("package:$packageName")
                                    ))
                                    overlayStatus = "Conceda a permissão e toque novamente"
                                }
                            }, colors = ButtonDefaults.buttonColors(containerColor = Green)) {
                                Text("Ativar painel flutuante", color = Color(0xFF07130D))
                            }
                            OutlinedButton(onClick = {
                                stopService(Intent(this@MainActivity, FloatingPanelService::class.java))
                                overlayStatus = "Painel flutuante desligado"
                            }) { Text("Desativar painel") }
                        }
                    }
                    Surface(color = Color(0xFF332B1C), shape = RoundedCornerShape(12.dp)) {
                        Text(
                            "Este app acompanha entregas por confirmação manual, salva preferências e verifica a conexão. " +
                                "Não controla o Rio Rise, não executa entregas no jogo e não contorna o anti-cheat.",
                            Modifier.padding(13.dp), color = Color(0xFFFFD58A), fontSize = 11.sp
                        )
                    }
                    Text("Configurações salvas neste aparelho", color = Color(0xFF718096),
                        modifier = Modifier.align(Alignment.CenterHorizontally), fontSize = 11.sp)
                }
            }
        }
    }
}
