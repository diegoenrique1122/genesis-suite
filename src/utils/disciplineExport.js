// F3 · Filas de la hoja «Disciplina Diaria» del expediente Excel (función pura, la usa exportService y las pruebas
// adversariales para comprobar qué llegaría al coach). Registros F3 (schema 5): estados canónicos por comida y hábitos
// opcionales (vacío = sin dato). Registros anteriores a F3: sus valores de entonces (YES/PARTIAL/NO/PENDING) con su procedencia.
export function disciplineExportRows(logs) {
  return (Array.isArray(logs) ? logs : []).map((log) => {
    const payload = log?.habits_data || {};
    const isF3 = String(payload.schema_version) === '5';
    const legacy = isF3 ? (payload.legacy || {}) : payload;
    const manualMetrics = isF3 ? (payload.habits || legacy.metrics || {}) : (payload.metrics || {});
    const training = legacy.training || {};
    const meals = Array.isArray(payload.meals) ? payload.meals : [];
    const count = (f3, old) => meals.filter((meal) => meal?.status === (isF3 ? f3 : old)).length;

    return {
      Fecha: log?.log_date,
      Fuente: payload.source || 'MANUAL_DISCIPLINE',
      Formato: isF3 ? 'F3' : 'Anterior a F3',
      Zona: payload.time_zone ?? '',
      Agua_Litros_Reportada: manualMetrics.water ?? '',
      Sueno_Horas_Reportado: manualMetrics.sleep ?? '',
      Pasos_Reportados: manualMetrics.steps ?? '',
      Entrenamiento_Declarado: isF3 ? (payload.training_declaration?.status ?? '') : '',
      Entrenamiento_Anterior_a_F3: training.completed ?? '',
      Nota: (isF3 ? payload.habits?.note : training.difficulty_note) ?? '',
      Comidas_Realizadas: count('REALIZADO', 'YES'),
      Comidas_Parciales: count('PARCIAL', 'PARTIAL'),
      Comidas_No_Realizadas: count('NO_REALIZADO', 'NO'),
      Comidas_Sin_Registrar: count('SIN_REGISTRAR', 'PENDING'),
      Cumplimiento_Genesis: log?.compliance_score ?? 'No evaluado',
    };
  });
}
