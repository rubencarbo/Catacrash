# Catacrash

Aplicación web (three.js, sin servidor) para **recrear escenarios de accidentes de tráfico** a escala real y, en fases posteriores, animar la secuencia del siniestro.

## Cómo se trabaja: del croquis al accidente en movimiento

Normalmente hay datos (como mínimo un croquis a mano) con las posiciones de los vehículos y los puntos de colisión; si no, el croquis se dibuja desde cero en la propia app (ver «Croquis nuevo desde cero»). Se trabaja en dos pasos:

Para crear el escenario se elige «Croquis + fotos del lugar»: la IA lee el croquis y usa las fotos (hasta 4) para completar lo que el dibujo no dice (carriles, señales, farolas, árboles, muros…); las posiciones, los choques y las huellas salen solo del croquis. Croquis y fotos se guardan con el caso y salen en el informe.

1. **Plano 2D (digitalización).** Vista cenital fija, sin tiempo. La app monta el escenario a partir del croquis y las fotos y lo muestra todo a la vez: la vía y sus carriles, señales (con su símbolo: STOP, ceda el paso, velocidad, semáforos), farolas, postes, árboles, muros, cada vehículo en todas sus posiciones numeradas en orden (A1, A2, A3… —varias antes del choque si hubo movimientos previos, la del choque, las posteriores si golpeó otras cosas y la final—), los puntos de colisión (PC1, PC2…: un vehículo puede chocar contra otros vehículos, muros o farolas) y las huellas de frenada. Todo se corrige con un clic y arrastrando: vehículos y sus posiciones, señales, semáforos, farolas, puntos de colisión y huellas se agarran directamente (también por su etiqueta o su símbolo), y las carreteras manteniendo pulsado medio segundo; al seleccionar un objeto, su barra tiene flechas para girarlo 15°, 90° o darle la vuelta, y alinearlo con la vía. Las marcas viales (líneas, STOP pintado, pasos de peatones, huellas) se dibujan siempre por encima del asfalto. Las etiquetas (A, A1 · inicial, PC…) no tapan los vehículos: se colocan separadas, encima o debajo, sin solaparse entre sí y unidas a su objeto con una línea recta; también se agarran para mover lo que señalan. Con «+ Añadir» se incorporan vehículos, posiciones antes o después del choque, puntos de colisión, señales, semáforos, farolas, árboles, postes, huellas de frenada, carreteras, muros o guardarraíles.
2. **Accidente en 3D con tiempo.** Al aceptar el plano, la app revisa lo que falta y convierte las posiciones en movimiento respetándolas todas: cada vehículo pasa por sus posiciones en orden, choca en el punto de colisión, pasa por sus posiciones posteriores y termina en la final. Con «Plano 2D» se vuelve en cualquier momento a corregir.

Lectura automática del croquis: se sube (o se pega) la foto del croquis dibujado a mano y Claude, un modelo de visión, lo interpreta: reconoce las vías y el cruce, cada vehículo con sus posiciones en orden (inicial, previas, choque, posteriores al choque, final o «PF»), los puntos de colisión («PC», también los secundarios), las huellas de frenada, las señales (STOP, ceda el paso, velocidad, semáforo), las marcas viales y los textos (nombre de la vía, punto kilométrico, sentidos, causa). La app monta el escenario a escala real: la escala sale de las cotas escritas si las hay, si no del ancho de la vía principal según su tipo y número de carriles, y si no del tamaño de los coches dibujados. Las vías secundarias terminan en el eje de la principal, los STOP llevan su línea de detención en el borde del cruce, los vehículos quedan con sus posiciones ① ② ③ El croquis no se pone en el suelo: la imagen original se guarda con el caso y sale en el informe; si se quiere comparar, se puede marcar «poner también el croquis en el suelo» y queda como calco alineado. Antes de crear la escena se muestra lo que se ha leído (resumen, vías, vehículos, señales, textos y dudas). Dentro de claude.ai funciona con la cuenta de quien la usa (pide permiso la primera vez); en una instalación propia, con una clave de la API de Anthropic guardada en el navegador. Los textos del croquis pasan al informe («Según el croquis»).

Versión para el móvil: se elige sola por el ancho de la ventana (menos de 1100 px) y cambia en el momento al girar el móvil o redimensionar la ventana. Incluye: la escena a pantalla completa con gestos (un dedo gira, dos dedos acercan y desplazan), botones de planta/3D, seguir al vehículo y encuadrar; barra inferior para reproducir (al inicio, play, instante del choque, barra de tiempo y velocidad 1×–0,1×); un botón por vehículo que abre su ficha (velocidad de llegada y en el impacto, Δv, aplastamiento, cuándo se detiene, posiciones del croquis y coherencia), donde se puede indicar una velocidad conocida; y un menú para fotografiar un croquis con la cámara o elegirlo de la galería (la app lo lee y monta la escena), abrir el informe, ver el ejemplo o abrir un escenario guardado. Para mover un vehículo, una señal, una posición del croquis o cualquier elemento, se mantiene el dedo quieto sobre él hasta que vibra y se arrastra (un dedo que se desliza sin esperar mueve la cámara). El menú también tiene «Croquis nuevo desde cero», con la misma paleta que en el ordenador.

Capas: dos botones en el panel de navegación (y en el móvil) muestran u ocultan las posiciones de los vehículos (①, intermedias, ②, ③ y el punto de colisión) y las marcas viales (líneas de las carreteras y glorietas, pasos de peatones, líneas de detención con su rótulo STOP, flechas y cebreados). Se recuerda la elección. Las señales verticales, semáforos, postes y demás objetos finos tienen un volumen de selección más grueso: se agarran y arrastran con facilidad, con preferencia sobre la carretera que hay debajo.

Mover cosas: vehículos, señales y objetos se arrastran directamente; carreteras, áreas, ríos, vallas, glorietas y fotos se mueven enteras manteniendo pulsado medio segundo sin mover y arrastrando. Al soltar un vehículo, la app pregunta qué es la nueva posición (① inicial, ② en el choque, ③ final, intermedia o solo en ese instante), sugiriendo la que corresponde al instante de la barra de tiempo; si su velocidad estaba fijada a mano, pregunta si recalcularla, y si se mueve la ② con el punto de colisión del croquis, si el PC se mueve con ella. Tras recalcular resume qué ha cambiado: velocidades, inicio de la secuencia, punto de colisión y coherencia con el croquis.

Posiciones del croquis (la forma principal de plantear el accidente): cada vehículo se sitúa como en el croquis del atestado, con contornos A1, A2, A3… que se arrastran y se giran.
- ② En el choque: dónde estaba en el instante del impacto. ① Inicial: dónde estaba al empezar (cuando surgió el peligro). ③ Final: dónde quedó. Intermedias: por dónde pasó.
- La app deduce el recorrido siguiendo la carretera entre las posiciones (si se cambia la carretera, el recorrido la sigue), hace que cada vehículo esté en su ② en t = 0 y empieza la secuencia con todos en su ①: si no se indica la velocidad, se calcula (el de recorrido más largo va a la velocidad habitual de la vía; con frenada previa, se compensa). Con ③ conocida, «Ajustar a los hechos» busca las velocidades que la reproducen.
- Al añadir un vehículo se elige qué posición se marca (② por defecto) y la app pide después las demás (① y ③), con la opción de saltarlas. Arrastrar el vehículo en un instante de la animación fija la posición de ese instante.

Uso guiado:
- **Al empezar**, el asistente «¿Cómo quieres empezar?» ofrece: carretera tipo (recta, curva, cruce en T o en X, glorieta, con el tipo de vía), captura aérea de Google Maps u ortofoto (calco con calibración de escala en dos clics), fotos del lugar o de Street View (encajadas en 3D), croquis a mano (la app lo lee y monta la escena; o solo como calco con el papel transparente), lugar real de España por coordenadas o dirección (ortofoto PNOA y relieve del IGN) o el ejemplo. Pegar una imagen con Ctrl+V en cualquier momento pregunta si es vista aérea, croquis o foto del lugar.
- **Pasos guiados** en la parte superior, en el orden de trabajo: 1 Lugar → 2 Croquis y fotos → 3 Vehículos (posiciones ① ② ③ de cada uno) → 4 Velocidades → 5 Ver e informe, con explicaciones de qué hacer y cuándo, y botones que lo hacen.
- **Vehículos con el ratón**: al colocar, clic (se alinea con el carril) o pulsar y arrastrar en el sentido de la marcha; el seleccionado se mueve arrastrando la carrocería y se gira con la flecha naranja de su dial (se ajusta a la vía; Mayús: pasos de 15°). Barra contextual junto al vehículo: girar ±15°, invertir sentido, alinear con la vía, darle movimiento o ajustar, duplicar y borrar.
- **Secuencia del accidente** (barra inferior): regla con INICIO y FIN editables y la marca del IMPACTO, y una pista por vehículo con su curva de velocidad, las acciones del conductor (se arrastran para cambiar el instante, doble clic en la pista para añadir frenadas, volantazos, aceleraciones…, clic derecho para quitar), las posiciones fijadas, el choque y el reposo. Arrastrando la regla o cualquier pista se va a ese instante y el vehículo se coloca en la escena arrastrándolo. Se puede plegar.
- **Mover y girar**: el cursor de mano indica qué se puede agarrar; mantener pulsado un vehículo y arrastrar lo mueve (también con la herramienta Vehículos abierta); el icono ↻ junto al vehículo se arrastra alrededor para girarlo.
- **Cámara**: por defecto, botón izquierdo gira e inclina, central (o derecho) desplaza la escena, la rueda acerca; opcional (izquierdo desplaza, derecho gira); panel de navegación con brújula (clic: norte arriba), acercar/alejar, girar 45°, planta ↔ 3D y ver todo; doble clic para ir a un punto; flechas y Q/E; transiciones suaves y sin atravesar el suelo.

El **editor de escenarios**:

| Herramienta | Atajo | Qué hace |
|---|---|---|
| Seleccionar | `V` | Selecciona y edita cualquier elemento; arrastra puntos de control y objetos. |
| Carretera | `C` | Dibuja el eje; sección editable (carriles, arcén, acera con bordillo, cuneta, aparcamiento, carril bici, tierra, hierba), marcas viales, bombeo, peralte y talud. Excava/rellena el terreno automáticamente. |
| Glorieta | `U` | Glorieta paramétrica: radio, ancho, carriles, gorjal, isleta (ajardinada, tierra, pavimentada) y borde exterior. |
| Áreas | `B` | Polígonos de asfalto, hormigón, adoquín, tierra, grava, hierba o cebreado; enrasados o elevados con bordillo (isletas). Para chaflanes de cruces, aparcamientos, explanadas o plazas. |
| Río / cauce | `A` | Excava el cauce y crea la lámina de agua. |
| Elementos lineales | `L` | Muros (hormigón, piedra, ladrillo, bloque), vallas, guardarraíl, barrera New Jersey, setos, bordillos y tendidos eléctricos/telefónicos con catenaria. |
| Vehículos y peatones | `H` | Catálogo de modelos reales (medidas y pesos por generación), 20 tipos genéricos (turismos, comerciales, camión, autobús, moto, bici, patinete, peatón), biblioteca propia y lectura de fichas pegadas (auto-data, km77, ficha ITV…). Se alinean solos con el carril. |
| Objetos | `O` | Árboles (9 especies, altura/tronco/copa/follaje), rocas, farolas (con luz real), semáforos, señales verticales, carteles, hitos, bolardos, mobiliario, edificios, casetas y marcas viales (paso de peatones, línea de detención, flechas). |
| Terreno | `T` | Pincel para subir, bajar, suavizar, aplanar o llevar a cota fija (desniveles, barrancos, rampas, terraplenes). |
| Calcos | `K` | Croquis manuscrito, capturas de Google Maps/Street View u ortofoto PNOA del IGN proyectados sobre el terreno, con calibración de escala. |
| Fotos de referencia | `I` | Fotos normales, panorámicas de móvil o 360° situadas en su punto de toma. «Ver desde aquí» superpone la foto a la escena para ajustar rumbo, inclinación, giro, altura y campo de visión. |
| Medir | `M` | Distancia 3D, horizontal, desnivel y pendiente. |

Vehículos: carrocería 3D generada a escala a partir de la ficha (largo, ancho, alto, batalla, vías, voladizos, rueda), color y matrícula. Cada dato indica su origen (catálogo, ficha, estimado o genérico); los que faltan (voladizos, altura del centro de gravedad, inercia de guiñada…) se estiman y se recalculan al corregir cualquier medida. Los daños se marcan por zonas en una silueta (lado, tramo, profundidad y banda de altura) y deforman la carrocería; cada vehículo guarda sus fotos.

Simulación física (no pericial, pero físicamente coherente): el movimiento de los vehículos no se dibuja a mano, lo calcula un motor en planta a paso de 1 ms.
- Neumáticos con fuerza lateral por deriva, frenada con ABS o con bloqueo (huella), tracción y rodadura, limitadas por el círculo de fricción μ·Fz; carga por rueda con transferencia longitudinal y lateral; adherencia según firme (asfalto, tierra, hierba) y estado (seco/mojado); pendiente del terreno.
- Choques entre carrocerías y contra muros, biondas, barreras, vallas, árboles, postes, señales y edificios con el modelo de impulso usado en reconstrucción: en el punto de contacto se conservan la cantidad de movimiento y el momento angular, la velocidad normal se invierte con un coeficiente de restitución bajo que disminuye con la velocidad (≈ 0,3 a 10 km/h, ≈ 0,05 por encima de 80 km/h) y la tangencial se anula si el rozamiento entre carrocerías (μ ≈ 0,55) lo permite; si no, deslizan. La energía cinética solo puede disminuir: lo que se pierde es la deformación. El impulso se aplica como un pulso de fuerza con la duración que corresponde al aplastamiento (≈ 0,07–0,12 s), las carrocerías quedan encajadas lo que se han aplastado sin atravesarse y los golpes posteriores (la trasera que gira, un segundo roce) son impactos secundarios.
- Daños calculados: la energía de deformación se reparte entre los dos según su rigidez (el frontal ≈ 800 N/m por kg de masa; el costado, algo más de la mitad) y el ancho de enganche, y da la profundidad del aplastamiento; lado y tramo salen de la zona de contacto. Deforman la carrocería desde el instante del choque.
- Conductor: sigue su ruta (generada por el carril o dibujada) a la velocidad indicada y ejecuta sus acciones (frenar, volantazo, acelerar, soltar). Tras el impacto pierde el control: los daños frenan algo (≈ 0,2) y, pasado el tiempo de reacción (0,8 s), pisa el freno (se puede desmarcar en el inspector). Con «llegar al punto de colisión en t = 0» la app ajusta su salida para que coincida con el punto marcado en el croquis, y con posición ② cada vehículo está exactamente en ella en t = 0 (la pequeña desviación del seguimiento de la ruta se reparte en el segundo y medio previo), de modo que el choque empieza en el punto de colisión.
- El croquis manda: sus posiciones son datos medidos, no resultados. Cada vehículo pasa por su ① (en el instante que le corresponde a su velocidad), está en su ② en t = 0 tocando al otro en el punto de colisión y termina exactamente en su ③: la trayectoria simulada tras el choque se corrige repartiendo la diferencia a lo largo del recorrido, y esa diferencia se muestra como medida de coherencia (buena por debajo de 1 m, aceptable hasta 3 m).
- Velocidades a partir del croquis, por el método de las cantidades de movimiento de los atestados: la distancia de ② a ③ da la velocidad de cada vehículo justo después del choque (con el mismo modelo de frenado tras el choque que la simulación, deslizando si gira) y la conservación de la cantidad de movimiento da las de llegada. Se resuelve por mínimos cuadrados con un apoyo débil en la velocidad habitual (la de la vía, o la de salir de un STOP o un ceda el paso), para que unos datos imprecisos no den velocidades absurdas. Después, unas simulaciones (Gauss–Newton) las afinan para que la física por sí sola caiga lo más cerca posible de ③. Si se sabe una velocidad, se escribe y se respeta.
- Croquis leído por la IA: las posiciones ② se ajustan lo mínimo para tocarse en el PC dibujado (el lado que golpea o es golpeado) y el PC queda fijo.
- Análisis: detecta las señales de STOP y ceda el paso que encara cada vehículo: si rebasó la línea sin detenerse o, tras detenerse, no cedió el paso al que venía por la vía preferente; la invasión del carril contrario solo cuenta como causa si el otro venía de frente.
- Resultados por vehículo: velocidad en el impacto, Δv, aplastamiento, fuerza máxima, reposo; y comparación con la posición final observada (contorno discontinuo).
- `npm test` ejecuta 28 comprobaciones de plausibilidad (distancias de frenada, crucero, curva, choque contra muro y poste, frontal, lateral y en cruce, conservación del momento, que la energía nunca aumente, giros acotados, detención tras el choque, huellas sin ABS) y una prueba del ajuste automático.

Ajustar a los hechos (reconstrucción inversa): cuando no se conocen las velocidades, la app las averigua. Se marcan los datos observados (posición final de cada vehículo según el croquis, aplastamiento medido en las fotos, longitud de la huella de frenada) y las incógnitas (velocidad, instante e intensidad de la frenada, volantazo). La búsqueda prueba cientos de simulaciones:
- Con punto de colisión fijado y frenada previa, la incógnita es la velocidad en el impacto y la inicial se deduce de las maniobras (como en una reconstrucción clásica); así las incógnitas quedan casi independientes.
- Rejilla sobre las velocidades, evolución diferencial (tolera que un pequeño cambio produzca un choque distinto), barridos locales y Nelder–Mead.
- Resultado: valores propuestos, margen compatible con la precisión de un croquis y, si las hay, otras combinaciones distintas que también cuadran (la solución no siempre es única). Se aplica con un clic y se puede deshacer.
- El instante de la frenada solo se busca si hay huella medida: la posición final por sí sola no lo determina.

Recolocar durante el accidente: con la barra de tiempo en cualquier instante, el vehículo seleccionado se arrastra o gira (G / R) tal como está en ese momento y la reconstrucción se adapta.
- Antes del choque: la ruta se rehace para pasar por la nueva posición y la velocidad se recalcula para que esté ahí en ese instante (posiciones iniciales o de aproximación).
- En el instante del impacto: además se desplaza el punto de colisión y los vehículos sincronizados llegan al nuevo punto.
- Después del choque o en reposo: queda como posición observada (o posición final) y se lanza «Ajustar a los hechos» para buscar las velocidades que la reproducen. Las posiciones observadas se ven como contornos con su instante y se pueden quitar en el inspector.

Daños: la carrocería se deforma de forma progresiva (aplastamiento con perfil redondeado, compresión en acordeón, capó pandeado, costados abombados, esquinas plegadas, arrugas irregulares), con pintura rascada, faros y pilotos rotos, retrovisores arrancados, parabrisas agrietado en golpes graves, ruedas desplazadas y restos (cristales, plásticos, pintura) esparcidos en el suelo desde el instante del choque.

Informe del accidente (botón del informe en la barra superior): análisis automático de la reconstrucción, orientativo y no pericial.
- Cronología: acciones de los conductores, inicio de la invasión del carril contrario, momento en que cada conductor puede ver al otro (línea de visión contra el relieve, árboles, edificios y muros), contactos y reposo.
- Factores: velocidad frente al límite (última señal R-301 que encara el vehículo o límite genérico de la vía), invasión del carril contrario o salida de la calzada, radio de la curva frente a la velocidad (habitual y límite físico), adherencia utilizada, tiempo de reacción (referencia 1 s) y si podía detenerse antes del punto de colisión, firme, luz y niebla.
- Evitabilidad: vuelve a simular el accidente desde las mismas posiciones cambiando una sola conducta: circular al límite, mantenerse en el carril (y el otro sin tener que esquivar) o frenar 1 s después de poder ver al otro. Dice si el choque se habría evitado y, si no, con qué Δv.
- Imágenes en planta (antes, impacto, posiciones finales) con trayectorias, velocidades, escala y norte; gráfica de velocidades; narración y conclusión prudente. Se imprime o se guarda en PDF.

Rendimiento: la simulación usa una caché de altura y firme, una rejilla espacial de obstáculos y se detiene cuando todo está en reposo (≈ 30–40 ms por simulación de 16 s con dos vehículos).

La línea de tiempo (0 = impacto) reproduce la simulación a varias velocidades con las velocidades instantáneas, marca acciones y contactos, ofrece cámaras libre, de seguimiento y del conductor y graba vídeo WebM.

Catálogo: `scripts/scrape_autodata.py` extrae de auto-data.net (uso personal) una versión representativa por generación y `scripts/normalize_catalog.py` genera `public/data/vehiculos.json`, que la app carga bajo demanda.

Cruces: cada carretera tiene una jerarquía (principal, normal, secundaria). Donde se solapan, la de menor rango se recorta, sus extremos toman la cota de la superior y las líneas de borde se interrumpen. Las glorietas tienen siempre el rango más alto.

Terreno: tamaño de 150 a 1000 m y malla de 2, 1 o 0,5 m. Relieve real importando el MDT del CNIG (GeoTIFF o ASC, en ETRS89 UTM o geográficas), descarga directa del IGN o relieve global (Terrarium) como respaldo. La barra de estado muestra la altitud real y las coordenadas UTM.

Ambiente: hora y mes (posición solar), firme mojado y niebla. Deshacer/rehacer, autoguardado en el navegador (IndexedDB) y exportación/importación en un único `.json`.

### Croquis nuevo desde cero

En el inicio, «Croquis nuevo desde cero» abre un plano vacío. En el ordenador, la paleta está siempre a la izquierda del plano; en el móvil, en «+ Añadir». Todo se **arrastra al plano** y se suelta donde va (o se pulsa y después se hace clic en el plano; en el móvil, se mantiene el dedo medio segundo sobre el elemento y se arrastra). Pestañas:

- **Vías**: recta, curva, cruce en T, cruce en X, glorieta, incorporación y autovía, con un dibujo de cada una. Debajo, un tipo rápido (convencional, secundaria, urbana, avenida, sentido único, autovía, camino), la vía vista desde arriba (carriles con su sentido, arcenes, aceras y líneas) y botones − / + para carriles, ancho de carril, arcén, acera, mediana, línea central, velocidad, longitud, radio, ángulo y orientación.
  - **Unir vías**: un cruce, una glorieta o una incorporación soltados encima de una vía se apoyan en ella (se orientan con ella y solo se añade lo que falta); una recta o una curva soltada junto al final de una vía la continúa con su misma sección. El terreno crece solo si las vías se salen de él.
  - **Modificar una vía**: clic sobre ella (o clic derecho, o «✎ Modificar una vía»; en el móvil, «✎ Modificar vía») y la paleta pasa a editarla: cambiar el tipo (de cruce en T a glorieta, de recta a curva…), los carriles y anchos de esa vía (con «Igual en todas las vías del cruce»), y la forma del conjunto. Las piezas de un cruce o de una glorieta se mueven juntas. Al seleccionar una vía solo se ven dos puntos naranjas en sus extremos, para alargarla o acortarla; «Doblar la vía» muestra todos sus puntos.
- **Vehículos** y **Animales** (perro, gato, conejo, zorro, jabalí, ciervo, caballo, vaca): se arrastra al plano donde estaba al principio (A1) y después se hace clic en A2, A3… Antes de cada clic se indica qué es esa posición: «De paso», «PC · choque» (PC1, PC2…) o «PF · final». Al marcar PF termina ese vehículo. Un animal o vehículo con una sola posición queda quieto.
- **Señales**, **Entorno** (árboles, farolas, postes, mobiliario urbano, muros…) y **Restos y huellas**: manchas (aceite, gasóleo, agua, refrigerante, arena, tierra; charco, reguero o salpicado), restos de la colisión (cristales, plásticos, piezas), piezas sueltas (paragolpes, retrovisor, tapacubos, rueda, faro, capó, matrícula), objetos en la vía (caja, neumático, saco, piedra, palé, bidón, rama, cilindro, esfera; con color y tamaño) y huellas de frenada tipo (recta, con desvío, derrape, moto) con su longitud.

Todo se gira con las flechas de su barra (15°, 90°, invertir) y se arrastra. Al seleccionar una posición, su barra muestra «A3 · PC1» y permite cambiarla a «De paso», «PC» o «PF».

**Aceptar el plano** pasa a 3D: cada vehículo o animal recorre sus posiciones en orden, llega al PC a la vez que el otro implicado, y del PC a la PF el movimiento lo decide la física del choque (conservación del momento, giro por impacto excéntrico, rozamiento). Antes, la app avisa de lo que falta o es dudoso (sin PC, sin PF, giros fuertes sin posiciones intermedias) con un botón para añadir la posición que falta; se puede seguir igualmente. «Plano 2D» vuelve a la edición en cualquier momento.

Rendimiento: la escena solo se redibuja cuando algo cambia (cámara, edición, animación), no 60 veces por segundo; en el móvil se limita la resolución y el tamaño de las sombras. Materiales compartidos entre objetos, los contornos de las posiciones liberan su memoria al reconstruirse y el historial de deshacer comparte el terreno entre estados en lugar de copiarlo.

## Desarrollo

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # dist/ (para Firebase Hosting)
npm run build:demo   # dist-demo/index.html autocontenido
```

Despliegue gratuito en Firebase Hosting (plan Spark): `npx firebase-tools deploy --only hosting` tras `npm run build`.

## Estructura

- `src/model` — modelo de datos, historial, vías tipo (`roadKits.ts`) y escenario de ejemplo.
- `src/scene` — generación 3D: terreno, carreteras, ríos, elementos lineales, objetos, animales, restos y manchas, calcos, cielo y luz.
- `src/tools` — herramientas de edición.
- `src/ui` — paneles (lista de escena, inspector, barra superior, paleta del plano y editor de vías).
- `src/io` — archivos y georreferenciación (UTM ETRS89, WMS del IGN).
