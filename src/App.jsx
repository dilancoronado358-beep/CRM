import { useState, useEffect, useRef } from "react";
import { useSupaState, sb, clearLocalAuthStorage, revokeSupabaseSession } from "./hooks/useSupaState";
import { useIsMobile } from "./hooks/useIsMobile";
import { T, applyTheme, resolveThemeId } from "./theme";
import { getApiUrl } from "./utils";

import { Av, Btn, ControlSegmentado, IndSupa, Ico, SpotlightSearch, ConfirmModal } from "./components/ui";
import { io } from "socket.io-client";
import { Toaster } from "sileo";
import "sileo/styles.css";
import { sileo } from "./utils/sileo";
import { checkPlanLimit } from "./utils/planes";

// Features
import { Dashboard } from "./features/Dashboard";
import { Contactos } from "./features/Contactos";
import { Empresas } from "./features/Empresas";
import { Pipeline } from "./features/Pipeline";
import { Deals } from "./features/Deals";
import { Actividades } from "./features/Actividades";
import { Tareas } from "./features/Tareas";
import { ModuloEmail } from "./features/ModuloEmail";
import { PlantillasEmail } from "./features/PlantillasEmail";
import { Notas } from "./features/Notas";
import { Reportes } from "./features/Reportes";
import { Configuracion } from "./features/Configuracion";
import { Productos } from "./features/Productos";
import { Tienda } from "./features/Tienda";
import { Facturacion } from "./features/Facturacion";
import { Calendario } from "./features/Calendario";
import { Automatizaciones } from "./features/Automatizaciones";
import { Documentos } from "./features/Documentos";
import { Formularios } from "./features/Formularios";
import { Websites } from "./features/Websites";
import { Playbook } from "./features/Playbook";
import { EmailSequences } from "./features/EmailSequences";
import { Finanzas } from "./features/Finanzas";
import { Caja } from "./features/Caja";
import { Cotizaciones } from "./features/Cotizaciones";
import { MensajesProgramados } from "./features/MensajesProgramados";
import { MiDia } from "./features/MiDia";
import { AgendaCitas } from "./features/AgendaCitas";
import { PortalClientes } from "./features/PortalClientes";
import { EncuestasNPS } from "./features/EncuestasNPS";
import { ProyectosEntrega } from "./features/ProyectosEntrega";
import { WidgetWeb } from "./features/WidgetWeb";
import { TicketsSoporte } from "./features/TicketsSoporte";
import { ContratosLegales } from "./features/ContratosLegales";
import { ActivosClientes } from "./features/ActivosClientes";
import { OrdenesTrabajo } from "./features/OrdenesTrabajo";
import { AuditoriaRespaldos } from "./features/AuditoriaRespaldos";
import { Cliente360 } from "./features/Cliente360";
import { TarjetasDigitales } from "./features/TarjetasDigitales";
import { CatalogoPublicoAdmin } from "./features/CatalogoPublicoAdmin";
import { BandejaOmnicanal } from "./features/BandejaOmnicanal";
import { NotificationCenter } from "./features/NotificationCenter";
import { DataHygiene } from "./features/DataHygiene";
import { Login } from "./features/Login";
import { Soporte } from "./features/Soporte";

// Public Views
import { FormularioPublico } from "./features/FormularioPublico";
import { LandingPagePublica } from "./features/LandingPagePublica";
import FirmaPublica from "./features/FirmaPublica";
import { PropuestaPublica } from "./features/PropuestaPublica";
import { AgendaPublica } from "./features/AgendaPublica";
import { PortalPublico } from "./features/PortalPublico";
import { EncuestaPublica } from "./features/EncuestaPublica";
import { CobroPublico } from "./features/CobroPublico";
import { WidgetPublico } from "./features/WidgetPublico";
import { ContratoPublico } from "./features/ContratoPublico";
import { TarjetaPublica } from "./features/TarjetaPublica";
import { CatalogoPublicoVista } from "./features/CatalogoPublicoVista";

// Chatbots y Chat Interno
import { ChatWhatsApp } from "./features/ChatWhatsApp";
import { ChatTelegram } from "./features/ChatTelegram";
import { ChatInstagram } from "./features/ChatInstagram";
import { ChatFacebook } from "./features/ChatFacebook";
import { ChatEquipo } from "./features/ChatEquipo";

// Qualifi Bot AI
import { QualifiBot } from "./components/QualifiBot";
import { SubscriptionBanner, SubscriptionLockScreen, RenewalModal } from "./components/SubscriptionGuard";
import { usePwaInstall, PwaInstallModal } from "./components/PwaInstallButton";
import { OWNER_ORG_ID, evaluateOrgAccess } from "./utils/suscripcion";
import { canAccessWhatsAppAccount } from "./utils/whatsappAccess";
import { canConfigureLeadSettings } from "./utils/customFields";
import {
  getAccessibleTeamRooms,
  getRoomDisplayInfo,
  countTotalUnreadTeamMessages,
  loadReadMap,
  loadNotifiedTeamMsgIds,
  markTeamMsgsNotified
} from "./utils/teamChat";
import {
  initAudioUnlock,
  getReminderPrefs,
  playNotificationChime,
  showDeviceNotification,
  evaluateDueReminders,
  markReminderFired
} from "./utils/reminderNotifications";
import { dispatchScheduledMessage } from "./utils/scheduledSender";
import { evaluateInactivityRules } from "./automationRunner";

// âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
// DICCIONARIO GLOBAL COMPLETO  (es = clave, en/ru/fr = traducciones)
// âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
const DICT = {
  // ——— Navegación principal ————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Control Center": { en: "Control Center", ru: "Панель управления", fr: "Tableau de Bord" },
  "Asistente Ensing": { en: "Ensing Assistant", ru: "Ассистент Ensing", fr: "Assistant Ensing" },
  "Pipeline (Kanban)": { en: "Pipeline", ru: "Воронка продаж", fr: "Pipeline" },
  "Deals / Oportunidades": { en: "Deals", ru: "Сделки", fr: "Opportunités" },
  "Directorio Contactos": { en: "Contacts", ru: "Контакты", fr: "Contacts" },
  "Empresas": { en: "Companies", ru: "Компании", fr: "Entreprises" },
  "Registro Actividades": { en: "Activity Log", ru: "Журнал активности", fr: "Journal d'Activités" },
  "Gestión de Tareas": { en: "Tasks", ru: "Задачи", fr: "Tâches" },
  "Catálogo & Precios": { en: "Catalog", ru: "Каталог", fr: "Catalogue" },
  "Bandeja de Correo": { en: "Inbox", ru: "Входящие", fr: "Boîte de Réception" },
  "Plantillas Email": { en: "Email Templates", ru: "Шаблоны", fr: "Modèles Email" },
  "Calendario Global": { en: "Calendar", ru: "Календарь", fr: "Calendrier" },
  "Gestión Documental": { en: "Documents", ru: "Документы", fr: "Documents" },
  "Automatizaciones": { en: "Automations", ru: "Автоматизация", fr: "Automatisations" },
  "Secuencias Email": { en: "Email Sequences", ru: "Цепочки писем", fr: "Séquences Email" },
  "Notas Internas": { en: "Notes", ru: "Заметки", fr: "Notes" },
  "Reportes Analíticos": { en: "Reports", ru: "Отчёты", fr: "Rapports" },
  "Finanzas & Comisiones": { en: "Finances", ru: "Финансы", fr: "Finances" },
  "Propuestas & Cotizaciones": { en: "Proposals & Quotes", ru: "Коммерческие предложения", fr: "Devis & Propositions" },
  "Mensajes Programados": { en: "Scheduled Messages", ru: "Отложенные сообщения", fr: "Messages Programmés" },
  "Mi Día de Ventas": { en: "My Sales Day", ru: "Мой день продаж", fr: "Ma Journée" },
  "Agenda de Citas": { en: "Appointment Booking", ru: "Онлайн-запись", fr: "Prise de RDV" },
  "Portal & Cobros": { en: "Client Portal & Billing", ru: "Портал и подписки", fr: "Portail & Abonnements" },
  "Caja": { en: "Cash Register", ru: "Касса", fr: "Caisse" },
  "Encuestas & Reseñas": { en: "Surveys & Reviews", ru: "Опросы и отзывы", fr: "Avis & Sondages" },
  "Proyectos & Entregas": { en: "Delivery Projects", ru: "Проекты и задачи", fr: "Projets & Livraisons" },
  "Contratos & Firmas": { en: "Contracts & Signatures", ru: "Договоры и подписи", fr: "Contrats & Signatures" },
  "Tickets & Soporte": { en: "Support Tickets", ru: "Тикеты поддержки", fr: "Tickets Support" },
  "Activos & Renovaciones": { en: "Client Assets & Renewals", ru: "Активы и продления", fr: "Actifs & Renouvellements" },
  "Widget Web": { en: "Web Widget", ru: "Веб-виджет", fr: "Widget Web" },
  "Limpieza de Datos": { en: "Data Hygiene", ru: "Очистка данных", fr: "Nettoyage des Données" },
  "Configuración": { en: "Settings", ru: "Настройки", fr: "Paramètres" },
  "Form Builder": { en: "Form Builder", ru: "Формы", fr: "Formulaires" },
  "Landing Pages": { en: "Landing Pages", ru: "Лендинги", fr: "Pages Web" },
  "Sales Playbook": { en: "Sales Playbook", ru: "База знаний", fr: "Wiki Ventes" },
  "Soporte ENSING": { en: "ENSING Support", ru: "Поддержка ENSING", fr: "Support ENSING" },
  "WhatsApp": { en: "WhatsApp", ru: "WhatsApp", fr: "WhatsApp" },
  "Chat de Equipo": { en: "Team Chat", ru: "Чат команды", fr: "Chat d'Équipe" },
  "Telegram": { en: "Telegram", ru: "Telegram", fr: "Telegram" },
  "Instagram": { en: "Instagram", ru: "Instagram", fr: "Instagram" },
  "Facebook": { en: "Facebook", ru: "Facebook", fr: "Facebook" },
  // ——— Grupos de navegación ————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Ventas": { en: "Sales", ru: "Продажи", fr: "Ventes" },
  "Agenda": { en: "Planner", ru: "Органайзер", fr: "Agenda" },
  "Facturación": { en: "Billing", ru: "Биллинг", fr: "Facturation" },
  "Comunicación": { en: "Communication", ru: "Связь", fr: "Communication" },
  "Herramientas": { en: "Tools", ru: "Инструменты", fr: "Outils" },
  "Sistema": { en: "System", ru: "Система", fr: "Système" },
  "Captación Leads": { en: "Lead Gen", ru: "Генерация лидов", fr: "Génération de Leads" },
  // ——— Acciones y botones globales ————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Guardar": { en: "Save", ru: "Сохранить", fr: "Enregistrer" },
  "Cancelar": { en: "Cancel", ru: "Отмена", fr: "Annuler" },
  "Eliminar": { en: "Delete", ru: "Удалить", fr: "Supprimer" },
  "Editar": { en: "Edit", ru: "Редактировать", fr: "Modifier" },
  "Crear": { en: "Create", ru: "Создать", fr: "Créer" },
  "Nuevo": { en: "New", ru: "Новый", fr: "Nouveau" },
  "Cerrar": { en: "Close", ru: "Закрыть", fr: "Fermer" },
  "Buscar": { en: "Search", ru: "Поиск", fr: "Rechercher" },
  "Filtrar": { en: "Filter", ru: "Фильтр", fr: "Filtrer" },
  "Exportar": { en: "Export", ru: "Экспорт", fr: "Exporter" },
  "Ver todos": { en: "View all", ru: "Посмотреть все", fr: "Voir tout" },
  "Confirmar": { en: "Confirm", ru: "Подтвердить", fr: "Confirmer" },
  "Agregar": { en: "Add", ru: "Добавить", fr: "Ajouter" },
  "Duplicar": { en: "Duplicate", ru: "Дублировать", fr: "Dupliquer" },
  "Publicar": { en: "Publish", ru: "Опубликовать", fr: "Publier" },
  "Activar": { en: "Activate", ru: "Активировать", fr: "Activer" },
  "Pausar": { en: "Pause", ru: "Приостановить", fr: "Mettre en pause" },
  "Importar": { en: "Import", ru: "Импорт", fr: "Importer" },
  // ——— Dashboard ———————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Pipeline Activo": { en: "Active Pipeline", ru: "Активная воронка", fr: "Pipeline Actif" },
  "Total Ganado": { en: "Total Won", ru: "Всего выиграно", fr: "Total Gagné" },
  "Tasa de Conversión": { en: "Conversion Rate", ru: "Коэффициент конверсии", fr: "Taux de Conversion" },
  "Contactos": { en: "Contacts", ru: "Контакты", fr: "Contacts" },
  "Actividades Pend.": { en: "Pending Activities", ru: "Ожидающие задачи", fr: "Activités en Attente" },
  "Emails Sin Leer": { en: "Unread Emails", ru: "Непрочитанные письма", fr: "Emails Non Lus" },
  "Embudo de Ventas": { en: "Sales Funnel", ru: "Воронка продаж", fr: "Entonnoir de Ventes" },
  "Revenue por etapa": { en: "Revenue by stage", ru: "Выручка по этапам", fr: "Revenu par étape" },
  "Tendencia Revenue": { en: "Revenue Trend", ru: "Динамика выручки", fr: "Tendance Revenus" },
  "Últimos 6 meses": { en: "Last 6 months", ru: "Последние 6 месяцев", fr: "6 derniers mois" },
  "Mejores Deals Activos": { en: "Top Active Deals", ru: "Лучшие сделки", fr: "Meilleurs Deals Actifs" },
  "Actividad Reciente": { en: "Recent Activity", ru: "Недавняя активность", fr: "Activité Récente" },
  "Ingresos": { en: "Revenue", ru: "Выручка", fr: "Revenus" },
  // ——— Pipeline & Deals ————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nuevo Deal": { en: "New Deal", ru: "Новая сделка", fr: "Nouveau Deal" },
  "Nuevo Pipeline": { en: "New Pipeline", ru: "Новая воронка", fr: "Nouveau Pipeline" },
  "Etapa": { en: "Stage", ru: "Этап", fr: "Étape" },
  "Probabilidad": { en: "Probability", ru: "Вероятность", fr: "Probabilité" },
  "Valor": { en: "Value", ru: "Стоимость", fr: "Valeur" },
  "Fecha Cierre": { en: "Close Date", ru: "Дата закрытия", fr: "Date de Clôture" },
  "Contacto": { en: "Contact", ru: "Контакт", fr: "Contact" },
  "Empresa": { en: "Company", ru: "Компания", fr: "Entreprise" },
  "Estado": { en: "Status", ru: "Статус", fr: "Statut" },
  "Ganado": { en: "Won", ru: "Выиграна", fr: "Gagné" },
  "Perdido": { en: "Lost", ru: "Проиграна", fr: "Perdu" },
  "En proceso": { en: "In Progress", ru: "В процессе", fr: "En Cours" },
  "sin deals": { en: "no deals", ru: "нет сделок", fr: "aucun deal" },
  "Agregar Deal": { en: "Add Deal", ru: "Добавить сделку", fr: "Ajouter un Deal" },
  // ——— Contactos & Empresas ————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nuevo Contacto": { en: "New Contact", ru: "Новый контакт", fr: "Nouveau Contact" },
  "Nueva Empresa": { en: "New Company", ru: "Новая компания", fr: "Nouvelle Entreprise" },
  "Nombre": { en: "Name", ru: "Имя", fr: "Nom" },
  "Teléfono": { en: "Phone", ru: "Телефон", fr: "Téléphone" },
  "Correo": { en: "Email", ru: "Электронная почта", fr: "Email" },
  "Cargo": { en: "Role", ru: "Должность", fr: "Poste" },
  "Lead": { en: "Lead", ru: "Лид", fr: "Lead" },
  "Cliente": { en: "Client", ru: "Клиент", fr: "Client" },
  "Prospecto": { en: "Prospect", ru: "Перспективный", fr: "Prospect" },
  "Industria": { en: "Industry", ru: "Отрасль", fr: "Secteur" },
  // ——— Tareas & Actividades ————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nueva Tarea": { en: "New Task", ru: "Новая задача", fr: "Nouvelle Tâche" },
  "Nueva Actividad": { en: "New Activity", ru: "Новое действие", fr: "Nouvelle Activité" },
  "Pendiente": { en: "Pending", ru: "В ожидании", fr: "En Attente" },
  "Completado": { en: "Completed", ru: "Завершено", fr: "Terminé" },
  "Vencida": { en: "Overdue", ru: "Просрочено", fr: "En Retard" },
  "Prioridad": { en: "Priority", ru: "Приоритет", fr: "Priorité" },
  "Alta": { en: "High", ru: "Высокий", fr: "Élevée" },
  "Media": { en: "Medium", ru: "Средний", fr: "Moyenne" },
  "Baja": { en: "Low", ru: "Низкий", fr: "Faible" },
  "Vencimiento": { en: "Due Date", ru: "Срок выполнения", fr: "Date d'Échéance" },
  "Descripción": { en: "Description", ru: "Описание", fr: "Description" },
  // ——— Email ———————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Redactar": { en: "Compose", ru: "Написать", fr: "Rédiger" },
  "Responder": { en: "Reply", ru: "Ответить", fr: "Répondre" },
  "Reenviar": { en: "Forward", ru: "Переслать", fr: "Transférer" },
  "Bandeja entrada": { en: "Inbox", ru: "Входящие", fr: "Boîte de Réception" },
  "Enviados": { en: "Sent", ru: "Отправленные", fr: "Envoyés" },
  "Borradores": { en: "Drafts", ru: "Черновики", fr: "Brouillons" },
  "Asunto": { en: "Subject", ru: "Тема", fr: "Objet" },
  "Para": { en: "To", ru: "Кому", fr: "À" },
  // ——— Automatizaciones ————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nuevo Flow": { en: "New Flow", ru: "Новый поток", fr: "Nouveau Flow" },
  "Ejecutar Prueba": { en: "Run Test", ru: "Запустить тест", fr: "Lancer le Test" },
  "Ejecutando...": { en: "Running...", ru: "Выполняется...", fr: "En cours..." },
  "En vivo": { en: "Live", ru: "Активен", fr: "En Direct" },
  "Pausado": { en: "Paused", ru: "Приостановлен", fr: "En Pause" },
  "ejecuciones": { en: "executions", ru: "выполнений", fr: "exécutions" },
  "nodos": { en: "nodes", ru: "узлов", fr: "noeuds" },
  "Agregar Nodo": { en: "Add Node", ru: "Добавить узел", fr: "Ajouter un Nœud" },
  "Motor de Automatización": { en: "Automation Engine", ru: "Движок автоматизации", fr: "Moteur d'Automatisation" },
  "Disparadores": { en: "Triggers", ru: "Триггеры", fr: "Déclencheurs" },
  "Acciones": { en: "Actions", ru: "Действия", fr: "Actions" },
  "Condiciones": { en: "Conditions", ru: "Условия", fr: "Conditions" },
  "Pipeline objetivo": { en: "Target Pipeline", ru: "Целевая воронка", fr: "Pipeline Cible" },
  "Todos los Pipelines": { en: "All Pipelines", ru: "Все воронки", fr: "Tous les Pipelines" },
  "Consola de Ejecución": { en: "Execution Console", ru: "Консоль выполнения", fr: "Console d'Exécution" },
  // ——— Configuración ———————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Ajustes CRM": { en: "CRM Settings", ru: "Настройки CRM", fr: "Paramètres CRM" },
  "Administración Global": { en: "Global Administration", ru: "Глобальное управление", fr: "Administration Globale" },
  "Mi Perfil": { en: "My Profile", ru: "Мой профиль", fr: "Mon Profil" },
  "Apariencia": { en: "Appearance", ru: "Внешний вид", fr: "Apparence" },
  "Recordatorios": { en: "Reminders", ru: "Напоминания", fr: "Rappels" },
  "Infraestructura": { en: "Infrastructure", ru: "Инфраструктура", fr: "Infrastructure" },
  "Equipo & Accesos": { en: "Team & Access", ru: "Команда и доступ", fr: "Équipe & Accès" },
  "SMTP / IMAP": { en: "SMTP / IMAP", ru: "SMTP / IMAP", fr: "SMTP / IMAP" },
  "API & Webhooks": { en: "API & Webhooks", ru: "API и вебхуки", fr: "API & Webhooks" },
  "Seguridad": { en: "Security", ru: "Безопасность", fr: "Sécurité" },
  "Avanzado": { en: "Advanced", ru: "Дополнительно", fr: "Avancé" },
  "Tema del Sistema": { en: "System Theme", ru: "Тема оформления", fr: "Thème du Système" },
  "Activo": { en: "Active", ru: "Активен", fr: "Actif" },
  "Idioma del Sistema": { en: "System Language", ru: "Язык системы", fr: "Langue du Système" },
  "Nombre Completo": { en: "Full Name", ru: "Полное имя", fr: "Nom Complet" },
  "Guardar Cambios": { en: "Save Changes", ru: "Сохранить изменения", fr: "Enregistrer les changements" },
  // ——— Formularios & Landing Pages —————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nueva Página": { en: "New Page", ru: "Новая страница", fr: "Nouvelle Page" },
  "Tus Páginas": { en: "Your Pages", ru: "Ваши страницы", fr: "Vos Pages" },
  "Vista Previa": { en: "Preview", ru: "Предпросмотр", fr: "Aperçu" },
  "Tipo de campo": { en: "Field type", ru: "Тип поля", fr: "Type de champ" },
  "Agregar Campo": { en: "Add Field", ru: "Добавить поле", fr: "Ajouter un Champ" },
  "Enlace del formulario": { en: "Form link", ru: "Ссылка формы", fr: "Lien du formulaire" },
  // ——— Notas ———————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Nueva Nota": { en: "New Note", ru: "Новая заметка", fr: "Nouvelle Note" },
  "Sin notas": { en: "No notes yet", ru: "Нет заметок", fr: "Aucune note" },
  // ——— Reportes ————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Resumen General": { en: "General Summary", ru: "Общая сводка", fr: "Résumé Général" },
  "Período": { en: "Period", ru: "Период", fr: "Période" },
  // ——— General / Misceláneos ———————————————————————————————————————————————————————————————————————————————————————————————————————————————
  "Cargando...": { en: "Loading...", ru: "Загрузка...", fr: "Chargement..." },
  "Sin resultados": { en: "No results", ru: "Нет результатов", fr: "Aucun résultat" },
  "Detalles": { en: "Details", ru: "Подробности", fr: "Détails" },
  "Historial": { en: "History", ru: "История", fr: "Historique" },
  "Archivos": { en: "Files", ru: "Файлы", fr: "Fichiers" },
  "Notas": { en: "Notes", ru: "Заметки", fr: "Notes" },
  "Fecha": { en: "Date", ru: "Дата", fr: "Date" },
  "Hora": { en: "Time", ru: "Время", fr: "Heure" },
  "Tipo": { en: "Type", ru: "Тип", fr: "Тип" },
  "Total": { en: "Total", ru: "Итого", fr: "Total" },
  "Cantidad": { en: "Amount", ru: "Количество", fr: "Montant" },
  "Precio": { en: "Price", ru: "Цена", fr: "Prix" },
  "Categoría": { en: "Category", ru: "Категория", fr: "Catégorie" },
  "Sin categoría": { en: "Uncategorized", ru: "Без категории", fr: "Sans catégorie" },
  "Etiquetas": { en: "Tags", ru: "Теги", fr: "Étiquettes" },
  "Fuente": { en: "Source", ru: "Источник", fr: "Source" },
  "Propietario": { en: "Owner", ru: "Владелец", fr: "Propriétaire" },
  "Añadir": { en: "Add", ru: "Добавить", fr: "Ajouter" },
  "Adjuntar": { en: "Attach", ru: "Прикрепить", fr: "Joindre" },
};


export default function App() {
  const { db, setDb, session, estadoSupa, isOnline, pendingSyncCount, sincronizarPendientes, cargando, cargandoFondo, isAppReady, guardarEnSupa, eliminarDeSupa, sendBroadcast, isRecoveryMode, setIsRecoveryMode, recargar } = useSupaState();
  const pwa = usePwaInstall();
  
  const currentThemeId = resolveThemeId(db?.usuario?.tema || localStorage.getItem("crm_theme") || "light");
  const logoUrl = currentThemeId === 'light'
    ? "/brand/logo-dark.png" // Logo oscuro (para fondo claro)
    : "/brand/logo-light.png"; // Logo claro (para fondo oscuro)

  const [modulo, setModulo] = useState(localStorage.getItem("crm_active_module") || "dashboard");
  useEffect(() => { localStorage.setItem("crm_active_module", modulo); }, [modulo]);
  
  const [focusEmailId, setFocusEmailId] = useState(null);
  const [focusDealId, setFocusDealId] = useState(null);
  const [focusContactoId, setFocusContactoId] = useState(null);
  const isMobile = useIsMobile(900);
  const [menuAbierto, setMenuAbierto] = useState(() => (typeof window !== "undefined" ? window.innerWidth > 900 : true));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useEffect(() => {
    if (!isMobile) setMobileMenuOpen(false);
  }, [isMobile]);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [hashURL, setHashURL] = useState(window.location.hash);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [logoutGlobal, setLogoutGlobal] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showRenewalModal, setShowRenewalModal] = useState(false);
  const [previewLockOwner, setPreviewLockOwner] = useState(false);
  const userMenuRef = useRef(null);
  const socketRef = useRef(null);
  const waAccessCtxRef = useRef({ accounts: [], usuario: null });
  const dbLatestRef = useRef(db);
  const reminderPrefsRef = useRef(getReminderPrefs(db.usuario));
  const seenNotifIdsRef = useRef(null);
  const seenTeamMsgIdsRef = useRef(null);
  const schedInFlightRef = useRef(new Set());
  const [teamUnreadTick, setTeamUnreadTick] = useState(0);
  useEffect(() => {
    dbLatestRef.current = db;
    waAccessCtxRef.current = { accounts: db.whatsapp_accounts || [], usuario: db.usuario || null };
  }, [db]);

  // Desbloquear Web Audio en la primera interacción + escuchar clics en notificaciones del Service Worker
  useEffect(() => {
    initAudioUnlock();
    const syncPrefs = () => {
      reminderPrefsRef.current = getReminderPrefs(dbLatestRef.current?.usuario);
    };
    syncPrefs();
    window.addEventListener("crm-reminder-prefs-changed", syncPrefs);

    const onSwMessage = (ev) => {
      if (ev.data?.type === "CRM_NAVIGATE" && ev.data?.modulo) {
        setModulo(ev.data.modulo);
      }
    };
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);

    return () => {
      window.removeEventListener("crm-reminder-prefs-changed", syncPrefs);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
    };
  }, []);

  useEffect(() => {
    reminderPrefsRef.current = getReminderPrefs(db.usuario);
    seenNotifIdsRef.current = null; // Re-sembrar al cambiar de usuario
    seenTeamMsgIdsRef.current = null;
  }, [db.usuario?.id, db.usuario?.org_id]);

  useEffect(() => {
    const onTeamRead = () => setTeamUnreadTick(v => v + 1);
    window.addEventListener("crm-team-chat-read-updated", onTeamRead);
    return () => window.removeEventListener("crm-team-chat-read-updated", onTeamRead);
  }, []);


  // SOCKET GLOBAL PARA NOTIFICACIONES Y SINCRONIZACIÓN EN VIVO DE ROLES / PERMISOS / ORGANIZACIONES
  useEffect(() => {
    const socket = io(getApiUrl(db), { transports: ["websocket", "polling"] });

    let hasConnectedOnce = false;
    const joinRoom = () => {
      const orgId = waAccessCtxRef.current?.usuario?.org_id;
      if (orgId) socket.emit("join_org", orgId);
      if (hasConnectedOnce) {
        window.dispatchEvent(new CustomEvent("crm-socket-reconnected"));
      }
      hasConnectedOnce = true;
    };
    socket.on("connect", joinRoom);
    if (socket.connected) joinRoom();

    // Sincronización instantánea multiusuario de tablas del CRM dentro de la misma organización
    socket.on("crm_db_change", (payload) => {
      if (!payload || !payload.table) return;
      window.dispatchEvent(new CustomEvent("crm-remote-sync", { detail: payload }));
    });

    // Cierre de sesión global instantáneo en todos los dispositivos conectados del mismo usuario
    socket.on("crm_force_logout", (payload) => {
      if (!payload) return;
      const currentUser = waAccessCtxRef.current?.usuario;
      let storedUser = null;
      try { storedUser = JSON.parse(localStorage.getItem("crm_usuario_activo") || "null"); } catch (_) {}
      const me = currentUser || storedUser;
      if (!me) return;
      const sameEmail = payload.email && me.email && String(payload.email).toLowerCase() === String(me.email).toLowerCase();
      const sameId = payload.user_id && me.id && String(payload.user_id) === String(me.id);
      if (sameEmail || sameId) {
        console.warn("🔒 Cerrando sesión por orden global desde otro dispositivo...");
        clearLocalAuthStorage();
        sb.auth.signOut({ scope: "local" }).catch(() => {});
        window.location.href = window.location.origin + window.location.pathname;
      }
    });

    socket.on("whatsapp_message", (msg) => {
      if (!msg.fromMe) {
        const msgAccId = msg.accountId || msg.account_id;
        const { accounts, usuario } = waAccessCtxRef.current;
        if (msgAccId) {
          const accObj = accounts.find(a => String(a.id) === String(msgAccId));
          if (!accObj || !canAccessWhatsAppAccount(accObj, usuario)) return;
        }
        const waBody = (msg.body || "").length > 60 ? msg.body.slice(0, 60) + "..." : (msg.body || "Nuevo mensaje");
        sileo.info({
          title: "Nuevo WhatsApp",
          description: waBody,
        });
        const rPrefs = reminderPrefsRef.current;
        if (rPrefs?.alertaWhatsApp !== false) {
          if (typeof document !== "undefined" && document.hidden) {
            showDeviceNotification({
              title: "Nuevo WhatsApp",
              body: waBody,
              tag: `wa-${msg.id || Date.now()}`,
              url: "whatsapp",
              prefs: rPrefs,
              onNavigate: setModulo
            });
          } else if (rPrefs?.soundEnabled !== false) {
            playNotificationChime(rPrefs.soundTone || "cristal", (rPrefs.soundVolume ?? 0.78) * 0.75);
          }
        }
      }
    });

    // Actualización instantánea de rol / permisos / creación de usuario (solo misma organización)
    socket.on("crm_user_updated", (updatedUser) => {
      if (!updatedUser) return;
      setDb(prev => {
        const activeOrg = prev.usuario?.org_id;
        if (activeOrg && updatedUser.org_id && String(updatedUser.org_id).toLowerCase() !== String(activeOrg).toLowerCase()) {
          return prev;
        }
        const list = prev.usuariosApp || [];
        const exists = list.some(u =>
          (updatedUser.id && u.id === updatedUser.id) || (updatedUser.email && u.email?.toLowerCase() === updatedUser.email.toLowerCase())
        );
        const nextUsers = exists
          ? list.map(u =>
              (updatedUser.id && u.id === updatedUser.id) || (updatedUser.email && u.email?.toLowerCase() === updatedUser.email.toLowerCase())
                ? { ...u, ...updatedUser }
                : u
            )
          : [...list, updatedUser];
        let nextUsuario = prev.usuario;
        if (prev.usuario && (
          (updatedUser.id && prev.usuario.id === updatedUser.id) ||
          (updatedUser.email && prev.usuario.email?.toLowerCase() === updatedUser.email.toLowerCase())
        )) {
          nextUsuario = { ...prev.usuario, ...updatedUser };
          try { localStorage.setItem("crm_usuario_activo", JSON.stringify(nextUsuario)); } catch (_) {}
        }
        return { ...prev, usuariosApp: nextUsers, usuario: nextUsuario };
      });
    });

    // Actualización instantánea de visibilidad/estado de canales WhatsApp (solo misma organización)
    socket.on("crm_wa_account_updated", (payload) => {
      if (!payload) return;
      setDb(prev => {
        const activeOrg = prev.usuario?.org_id;
        const payloadOrg = payload.org_id || payload.account?.org_id;
        if (activeOrg && payloadOrg && String(payloadOrg).toLowerCase() !== String(activeOrg).toLowerCase()) {
          return prev;
        }
        const list = prev.whatsapp_accounts || [];
        if (payload.action === "delete" && payload.id) {
          return { ...prev, whatsapp_accounts: list.filter(a => a.id !== payload.id) };
        }
        if (payload.account?.id) {
          const exists = list.some(a => a.id === payload.account.id);
          return {
            ...prev,
            whatsapp_accounts: exists
              ? list.map(a => a.id === payload.account.id ? { ...a, ...payload.account } : a)
              : [...list, payload.account]
          };
        }
        return prev;
      });
    });

    // Actualización instantánea de bloqueo/avisos de organización (solo org activa o dueño global)
    socket.on("crm_org_updated", ({ org }) => {
      if (!org?.id) return;
      setDb(prev => {
        const activeOrg = prev.usuario?.org_id;
        const isOwner = String(activeOrg || "").toLowerCase() === OWNER_ORG_ID || Boolean(prev.usuario?.id && localStorage.getItem("crm_owner_id") === prev.usuario.id);
        if (!isOwner && String(org.id).toLowerCase() !== String(activeOrg || "").toLowerCase()) {
          return prev;
        }
        const list = prev.organizacion || [];
        const exists = list.some(o => o.id === org.id);
        return {
          ...prev,
          organizacion: exists ? list.map(o => o.id === org.id ? { ...o, ...org } : o) : [...list, org]
        };
      });
    });

    socketRef.current = socket;
    window.emitCrmSync = (event, payload) => {
      try { socketRef.current?.emit(event, payload); } catch (_) {}
    };

    // Listener para disparar workflows desde useSupaState (CustomEvent Fallback)
    const handleSupaDealUpdate = (e) => {
      const { dealId, etapaId } = e.detail;
      if (socketRef.current && socketRef.current.connected) {
        console.log(`🔌 [App Socket] Emitiendo workflow_trigger para ${dealId}`);
        socketRef.current.emit('workflow_trigger', { dealId, etapaId });
      }
    };
    window.addEventListener('supa-deal-updated', handleSupaDealUpdate);

    return () => {
      window.removeEventListener('supa-deal-updated', handleSupaDealUpdate);
      if (window.emitCrmSync) delete window.emitCrmSync;
      socket.disconnect();
    };
  }, []);

  // Unirse a la sala de la organización en cuanto cargue o cambie org_id
  useEffect(() => {
    if (db.usuario?.org_id && socketRef.current?.connected) {
      socketRef.current.emit("join_org", db.usuario.org_id);
    }
  }, [db.usuario?.org_id]);

  // Motor continuo de Recordatorios (Actividades con hora, Tareas programadas, Tareas del día y Cierres próximos)
  useEffect(() => {
    if (!db.usuario?.id) return;

    const checkReminders = async () => {
      const latestDb = dbLatestRef.current;
      if (!latestDb?.usuario) return;
      const prefs = reminderPrefsRef.current || getReminderPrefs(latestDb.usuario);
      const dueList = evaluateDueReminders({ db: latestDb, prefs, now: new Date() });
      if (!dueList.length) return;

      for (const item of dueList.slice(0, 4)) {
        markReminderFired(item.key);
        sileo.info({
          title: item.title,
          description: item.body,
        });
        await showDeviceNotification({
          title: item.title,
          body: item.body,
          tag: item.key,
          url: item.url,
          prefs,
          onNavigate: setModulo
        });

        if (item.persistNotif && latestDb.usuario?.id) {
          const notifId = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          if (seenNotifIdsRef.current) seenNotifIdsRef.current.add(notifId);
          guardarEnSupa("notificaciones", {
            id: notifId,
            usuario_id: latestDb.usuario.id,
            titulo: item.title,
            mensaje: item.body,
            tipo: "info",
            url: item.url || "tareas",
            leida: false,
            creado: new Date().toISOString()
          }).catch(() => {});
        }
      }
    };

    const initialTimer = setTimeout(checkReminders, 1800);
    const interval = setInterval(checkReminders, 20000);
    const onVisible = () => {
      if (document.visibilityState === "visible") checkReminders();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [db.usuario?.id, db.tareas?.length, db.actividades?.length, db.deals?.length]);

  // Escuchar nuevas notificaciones del CRM en tiempo real (asignaciones, automatizaciones) y avisar con sonido + navegador
  useEffect(() => {
    if (!db.usuario?.id || !Array.isArray(db.notificaciones)) return;
    if (cargando || cargandoFondo) return;

    const myId = String(db.usuario.id);
    const mine = db.notificaciones.filter(n => n && (!n.usuario_id || String(n.usuario_id) === myId));

    // Primera pasada tras completar la hidratación inicial: registrar historial sin emitir alertas falsas
    if (seenNotifIdsRef.current === null) {
      seenNotifIdsRef.current = new Set(mine.map(n => String(n.id)));
      return;
    }

    const nowMs = Date.now();
    const LIVE_NOTIF_MAX_AGE_MS = 5 * 60 * 1000;
    let notifiedSet = new Set();
    const notifStorageKey = `crm_notified_crm_notifs_${myId}`;
    try {
      const saved = JSON.parse(localStorage.getItem(notifStorageKey) || "[]");
      if (Array.isArray(saved)) notifiedSet = new Set(saved.map(String));
    } catch (_) {}

    const brandNew = [];
    for (const n of mine) {
      const nid = String(n.id);
      if (seenNotifIdsRef.current.has(nid)) continue;
      seenNotifIdsRef.current.add(nid);
      if (n.leida || notifiedSet.has(nid)) continue;
      const ts = new Date(n.creado || 0).getTime();
      if (!Number.isNaN(ts) && (nowMs - ts) > LIVE_NOTIF_MAX_AGE_MS) continue;
      brandNew.push(n);
    }

    if (brandNew.length > 0) {
      try {
        const merged = Array.from(new Set([...notifiedSet, ...brandNew.map(n => String(n.id))])).slice(-200);
        localStorage.setItem(notifStorageKey, JSON.stringify(merged));
      } catch (_) {}
      const prefs = reminderPrefsRef.current || getReminderPrefs(db.usuario);
      if (prefs.alertaNuevasNotif !== false) {
        const latest = brandNew[0];
        showDeviceNotification({
          title: latest.titulo || "Nueva notificación CRM",
          body: latest.mensaje || "",
          tag: `crm-noti-${latest.id}`,
          url: latest.url || "pipeline",
          prefs,
          onNavigate: setModulo
        });
      }
    }
  }, [db.notificaciones, db.usuario?.id, cargando, cargandoFondo]);

  // Escuchar mensajes nuevos del Chat de Equipo (1 a 1 o grupos) y notificar con sonido + navegador
  useEffect(() => {
    if (!db.usuario?.id || !Array.isArray(db.team_chat_messages)) return;
    // Esperar a que termine la carga inicial (crítica y de fondo) para evitar alertas falsas con mensajes históricos
    if (cargando || cargandoFondo) return;

    const rooms = getAccessibleTeamRooms(db.team_chat_rooms, db.usuario);
    const roomById = new Map(rooms.map(r => [r.id, r]));
    const myId = String(db.usuario.id);
    const accessibleMsgs = db.team_chat_messages.filter(m => m && !m.eliminado && roomById.has(m.room_id));

    // Primera pasada tras hidratar datos: registrar todos los mensajes ya existentes sin disparar toast ni sonido
    if (seenTeamMsgIdsRef.current === null) {
      seenTeamMsgIdsRef.current = new Set(accessibleMsgs.map(m => String(m.id)));
      return;
    }

    const nowMs = Date.now();
    const LIVE_MSG_MAX_AGE_MS = 5 * 60 * 1000; // Solo alertar en vivo mensajes realmente recientes (<= 5 min)
    const readMap = loadReadMap(myId);
    const notifiedIds = loadNotifiedTeamMsgIds(myId);

    let sawNew = false;
    const incoming = [];
    for (const m of accessibleMsgs) {
      const mid = String(m.id);
      if (seenTeamMsgIdsRef.current.has(mid)) continue;
      seenTeamMsgIdsRef.current.add(mid);
      sawNew = true;

      // Ignorar mensajes propios
      if (String(m.sender_id || "") === myId) continue;
      // No repetir alertas para mensajes ya notificados antes (incluso tras recargar el navegador)
      if (notifiedIds.has(mid)) continue;

      const msgTs = new Date(m.creado || 0).getTime();
      if (Number.isNaN(msgTs)) continue;

      // No notificar si el usuario ya leyó esta sala hasta o después de este mensaje (local o en otro dispositivo)
      const room = roomById.get(m.room_id);
      const localReadTs = Number(readMap[m.room_id] || 0);
      const remoteReadTs = Number(room?.peer_meta?.__read_by?.[myId]?.ts || 0);
      if (msgTs <= Math.max(localReadTs, remoteReadTs)) continue;

      // No notificar historial antiguo que llega tras una reconexión o carga diferida
      if ((nowMs - msgTs) > LIVE_MSG_MAX_AGE_MS) continue;

      incoming.push(m);
    }

    if (sawNew) {
      setTeamUnreadTick(v => v + 1);
    }

    if (incoming.length > 0) {
      incoming.sort((a, b) => new Date(a.creado || 0).getTime() - new Date(b.creado || 0).getTime());
      markTeamMsgsNotified(myId, incoming.map(m => m.id));
      const latest = incoming[incoming.length - 1];
      const viewingSameRoom = modulo === "chat_equipo" && window.__CRM_ACTIVE_TEAM_ROOM__ === latest.room_id && !document.hidden;
      const mentions = Array.isArray(latest.reacciones?.__mentions) ? latest.reacciones.__mentions.map(String) : [];
      const isMentioned = mentions.includes(myId) || mentions.includes("*");

      if (!viewingSameRoom || isMentioned) {
        const room = roomById.get(latest.room_id);
        const roomInfo = getRoomDisplayInfo(room, db.usuario, db.usuariosApp);
        const roomLabel = room?.es_general ? "#General" : roomInfo.title;
        const title = isMentioned
          ? `${latest.sender_name || "Compañero"} te mencionó en ${room?.tipo === "group" ? roomLabel : "el chat"}`
          : room?.tipo === "group"
            ? `${latest.sender_name || "Compañero"} en ${roomLabel}`
            : `Mensaje de ${latest.sender_name || roomInfo.title}`;
        const body = latest.texto
          ? (latest.texto.length > 90 ? latest.texto.slice(0, 90) + "..." : latest.texto)
          : latest.deal_ref
            ? `Compartió el lead "${latest.deal_ref.titulo}"`
            : latest.adjunto
              ? (latest.adjunto.tipo === "audio"
                ? `Envió una nota de voz (${latest.adjunto.duracion || "audio"})`
                : `Envió ${latest.adjunto.tipo === "img" ? "una imagen" : latest.adjunto.nombre}`)
              : "Nuevo mensaje";

        const prefs = reminderPrefsRef.current || getReminderPrefs(db.usuario);
        if (!viewingSameRoom) {
          if (isMentioned) {
            sileo.warning({ title, description: body });
          } else {
            sileo.info({ title, description: body });
          }
        }

        if (typeof document !== "undefined" && document.hidden) {
          showDeviceNotification({
            title,
            body,
            tag: `team-msg-${latest.id}`,
            url: "chat_equipo",
            prefs,
            onNavigate: setModulo
          });
        } else if (prefs.soundEnabled !== false) {
          const vol = isMentioned ? Math.min(1, prefs.soundVolume ?? 0.85) : (prefs.soundVolume ?? 0.78) * 0.8;
          playNotificationChime(prefs.soundTone || "cristal", vol);
        }
      }
    }
  }, [db.team_chat_messages, db.team_chat_rooms, db.usuario?.id, modulo, cargando, cargandoFondo]);

  // Motor de envío automático de Mensajes Programados (WhatsApp y Correo) cada 20 segundos
  useEffect(() => {
    if (!db.usuario?.id) return;

    const runScheduledQueue = async () => {
      const latestDb = dbLatestRef.current;
      if (!latestDb?.usuario?.id) return;
      const list = Array.isArray(latestDb.scheduled_messages) ? latestDb.scheduled_messages : [];
      if (list.length === 0) return;

      const nowMs = Date.now();
      const myId = String(latestDb.usuario.id);
      const isAdmin = latestDb.usuario.role === "admin";

      const due = list.filter(m => {
        if (!m || m.estado !== "pendiente" || !m.programado_para) return false;
        if (schedInFlightRef.current.has(m.id)) return false;
        const ts = new Date(m.programado_para).getTime();
        if (isNaN(ts) || ts > nowMs) return false;
        // Evitar envíos duplicados entre distintos equipos: lo envía quien lo creó,
        // o un admin si ya pasaron 90s y el creador no está conectado.
        if (m.creado_por_id && String(m.creado_por_id) !== myId) {
          return isAdmin && (nowMs - ts > 90000);
        }
        return true;
      });

      for (const item of due) {
        schedInFlightRef.current.add(item.id);
        try {
          // Cancelación inteligente: si el recordatorio de cobranza corresponde a una cuota/enlace ya pagado o con comprobante subido, omitir
          if (item.cancel_on_payment && (item.payment_link_id || (item.plan_pago_id && item.cuota_id))) {
            const linkedPay = item.payment_link_id
              ? (latestDb.enlaces_cobro || []).find(l => l && l.id === item.payment_link_id)
              : null;
            const linkedPlan = item.plan_pago_id
              ? (latestDb.planes_pago || []).find(p => p && p.id === item.plan_pago_id)
              : null;
            const linkedCuota = (linkedPlan?.cuotas || []).find(c => c && c.id === item.cuota_id);
            const alreadyPaidOrReview =
              (linkedPay && (linkedPay.estado === "aprobado" || linkedPay.estado === "comprobante_subido")) ||
              (linkedCuota && linkedCuota.estado === "pagada");
            if (alreadyPaidOrReview) {
              await guardarEnSupa("scheduled_messages", {
                ...item,
                estado: "cancelado",
                error_msg: "Cancelado automáticamente porque el pago ya fue recibido o está en revisión"
              }).catch(() => {});
              continue;
            }
          }

          // Cancelación inteligente: si el seguimiento venía de automatización y el lead ya cambió de etapa o se cerró, omitir
          if (item.cancel_on_stage_change && item.deal_id) {
            const linkedDeal = (latestDb.deals || []).find(d => d && d.id === item.deal_id);
            const pl = linkedDeal ? (latestDb.pipelines || []).find(p => p.id === linkedDeal.pipeline_id) : null;
            const et = pl?.etapas?.find(e => e.id === linkedDeal?.etapa_id);
            const stageChanged = !linkedDeal || et?.es_ganado || et?.es_perdido || (item.origin_etapa_id && linkedDeal.etapa_id !== item.origin_etapa_id);
            if (stageChanged) {
              await guardarEnSupa("scheduled_messages", {
                ...item,
                estado: "cancelado",
                error_msg: "Cancelado automáticamente porque el lead ya avanzó de etapa o se cerró"
              }).catch(() => {});
              continue;
            }
          }

          const res = await dispatchScheduledMessage(item, latestDb, guardarEnSupa);
          const prefs = reminderPrefsRef.current || getReminderPrefs(latestDb.usuario);
          if (res.ok) {
            const title = `Mensaje programado enviado (${item.canal === "whatsapp" ? "WhatsApp" : "Correo"})`;
            const body = `Para ${item.contacto_nombre || item.destino}`;
            sileo.success({ title, description: body });
            if (typeof document !== "undefined" && document.hidden) {
              showDeviceNotification({ title, body, tag: `sched-${item.id}`, url: "programados", prefs, onNavigate: setModulo });
            } else if (prefs.soundEnabled !== false) {
              playNotificationChime(prefs.soundTone || "cristal", (prefs.soundVolume ?? 0.78) * 0.7);
            }
          } else {
            sileo.error({
              title: "Falló un mensaje programado",
              description: `${item.contacto_nombre || item.destino}: ${res.error || "Error"}`
            });
          }
        } finally {
          schedInFlightRef.current.delete(item.id);
        }
      }
    };

    const initT = setTimeout(runScheduledQueue, 3000);
    const interval = setInterval(runScheduledQueue, 20000);
    const onVis = () => {
      if (document.visibilityState === "visible") runScheduledQueue();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(initT);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [db.usuario?.id, db.scheduled_messages?.length]);

  // Motor de Automatizaciones por Inactividad (leads estancados en una etapa X horas/días)
  useEffect(() => {
    if (!db.usuario?.id) return;
    let running = false;
    const runInactivity = async () => {
      if (running) return;
      const latestDb = dbLatestRef.current;
      if (!latestDb?.usuario?.id || !canConfigureLeadSettings(latestDb.usuario)) return;
      running = true;
      try {
        await evaluateInactivityRules(latestDb, { guardarEnSupa, eliminarDeSupa });
      } catch (_) {}
      finally {
        running = false;
      }
    };
    const t0 = setTimeout(runInactivity, 9000);
    const iv = setInterval(runInactivity, 60000);
    return () => {
      clearTimeout(t0);
      clearInterval(iv);
    };
  }, [db.usuario?.id, db.automatizaciones?.length]);

  useEffect(() => {
    const clickAfuera = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setShowUserMenu(false);
    };
    if (showUserMenu) document.addEventListener("mousedown", clickAfuera);
    return () => document.removeEventListener("mousedown", clickAfuera);
  }, [showUserMenu]);

  useEffect(() => {
    // Apply theme on mount and whenever user changes it
    const themeId = resolveThemeId(db.usuario?.tema || localStorage.getItem("crm_theme") || "light");
    applyTheme(themeId);
  }, [db.usuario?.tema]);

  // Reset de UI al cambiar de usuario o entrar
  useEffect(() => {
    setSpotlightOpen(false);
    setShowLogoutConfirm(false);
  }, [session?.user?.id]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // 1. Spotlight (Ctrl/Cmd + K)
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSpotlightOpen(prev => !prev);
      }
      // 2. ESC para cerrar todo
      if (e.key === "Escape") {
        setSpotlightOpen(false);
        setShowLogoutConfirm(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // 1. Mostrar pantalla de carga global SOLO acaba de hacer login explícitamente
  const isJustLoggedIn = sessionStorage.getItem("just_logged_in") === "true";

  // Limpiar la bandera cuando ya terminó de cargar con un pequeño delay para evitar flashing
  useEffect(() => {
    if (isJustLoggedIn && !cargando) {
      const t = setTimeout(() => {
        sessionStorage.removeItem("just_logged_in");
      }, 500);
      return () => clearTimeout(t);
    }
  }, [isJustLoggedIn, cargando]);

  // 2. Si es una redirección de recuperación de contraseña de Supabase (o error de la misma)
  const isUrlRecovering = (
    window.location.href.includes("type=recovery") ||
    window.location.hash.includes("type=recovery") ||
    window.location.hash.includes("recovery-confirm") ||
    window.location.search.includes("type=recovery") ||
    window.location.href.includes("error_code=otp_expired") ||
    window.location.href.includes("error_code=access_denied")
  );

  useEffect(() => {
    if (isUrlRecovering) setIsRecoveryMode(true);
  }, [isUrlRecovering]);

  if (isUrlRecovering || isRecoveryMode) {
    const isExpired = window.location.href.includes("otp_expired");
    return <Login forceView={isExpired ? "recovery" : "new-password"} />;
  }

  if (isJustLoggedIn && cargando) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", width: "100vw", alignItems: "center", justifyContent: "center", background: T.bg0, color: T.white }}>
        <div style={{ marginBottom: 32, display: "flex", alignItems: "center", justifyContent: "center", animation: "pulse 2s infinite" }}>
          <img src={logoUrl} alt="Logo" style={{ width: 220, height: "auto", objectFit: "contain", transform: "translateX(12px)" }} />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", color: T.whiteDim, fontSize: 13, fontWeight: 500 }}>
          <div style={{ width: 14, height: 14, border: `2px solid ${T.tealSoft}`, borderTopColor: T.teal, borderRadius: "50%", animation: "spin 1s linear infinite" }} />
          Entrando a tu cuenta y sincronizando...
        </div>
        <style>{`
          @keyframes spin { to { transform: rotate(360deg); } }
          @keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .7; transform: scale(0.95); } }
        `}</style>
      </div>
    );
  }


  if (hashURL.startsWith("#/f/")) {
    const formId = hashURL.replace("#/f/", "");
    return <FormularioPublico formId={formId} />;
  }
  if (hashURL.startsWith("#/sites/")) {
    const siteSlug = hashURL.replace("#/sites/", "");
    return <LandingPagePublica siteSlug={siteSlug} />;
  }
  if (hashURL.startsWith("#/sign/")) {
    const token = hashURL.replace("#/sign/", "");
    return <FirmaPublica token={token} />;
  }
  if (hashURL.startsWith("#/propuesta/")) {
    const token = hashURL.replace("#/propuesta/", "").split("?")[0];
    return <PropuestaPublica token={token} />;
  }
  if (hashURL.startsWith("#/agendar/")) {
    const bkSlug = hashURL.replace("#/agendar/", "").split("?")[0];
    return <AgendaPublica slug={bkSlug} />;
  }
  if (hashURL.startsWith("#/portal/")) {
    const ptToken = hashURL.replace("#/portal/", "").split("?")[0];
    return <PortalPublico token={ptToken} />;
  }
  if (hashURL.startsWith("#/encuesta/")) {
    const encToken = hashURL.replace("#/encuesta/", "").split("?")[0];
    return <EncuestaPublica token={encToken} />;
  }
  if (hashURL.startsWith("#/cobro/")) {
    const cobToken = hashURL.replace("#/cobro/", "").split("?")[0];
    return <CobroPublico token={cobToken} />;
  }
  if (hashURL.startsWith("#/widget/")) {
    const wdgToken = hashURL.replace("#/widget/", "").split("?")[0];
    return <WidgetPublico token={wdgToken} />;
  }
  if (hashURL.startsWith("#/contrato/")) {
    const cTok = hashURL.replace("#/contrato/", "").split("?")[0];
    return <ContratoPublico token={cTok} />;
  }
  if (hashURL.startsWith("#/card/")) {
    const cardSlug = hashURL.replace("#/card/", "").split("?")[0];
    return <TarjetaPublica slug={cardSlug} />;
  }
  if (hashURL.startsWith("#/catalogo/")) {
    const catSlug = hashURL.replace("#/catalogo/", "").split("?")[0];
    return <CatalogoPublicoVista slug={catSlug} />;
  }

  // Prevención de Crash por Anclas en Landing Pages
  if (hashURL === "#form-section" || hashURL === "#features-section") {
    window.location.hash = ""; // Limpiar hash para que cargue el dashboard por defecto
    return null; // Evitar render hasta que cambie el hash
  }

  if (loggingOut) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", width: "100vw", alignItems: "center", justifyContent: "center", background: T.bg0, color: T.white }}>
        <div style={{ width: 48, height: 48, borderRadius: 12, background: T.redS, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid rgba(239, 68, 68, 0.3)`, marginBottom: 24 }}>
          <Ico k="lock" size={28} style={{ color: T.red }} />
        </div>
        <div style={{ fontWeight: 800, fontSize: 24, letterSpacing: "-.02em", marginBottom: 16 }}>
          CERRANDO SE<span style={{ color: T.red }}>SIÓN</span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", color: T.whiteDim, fontSize: 13, fontWeight: 500 }}>
          <div style={{ width: 14, height: 14, border: `2px solid ${T.red}20`, borderTopColor: T.red, borderRadius: "50%", animation: "spin 1s linear infinite" }} />
          Sincronizando y saliendo de forma segura...
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!session && !db.usuario) {
    return <Login db={db} setDb={setDb} recargar={recargar} />;
  }

  // Guardia de seguridad: si hay sesión pero el perfil aún no cargó (móviles),
  // mostrar carga en lugar de renderizar la app sin datos de usuario (pantalla negra)
  if (session && !db.usuario) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", width: "100vw", alignItems: "center", justifyContent: "center", background: T.bg0, color: T.white }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
          <div style={{ marginBottom: 16 }}>
            <img src={logoUrl} alt="Logo" style={{ width: 220, height: "auto", objectFit: "contain", transform: "translateX(12px)" }} />
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", color: T.whiteDim, fontSize: 13, fontWeight: 500 }}>
            <div style={{ width: 14, height: 14, border: `2px solid ${T.tealSoft}`, borderTopColor: T.teal, borderRadius: "50%", animation: "spin 1s linear infinite" }} />
            Cargando tu perfil...
          </div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  // 3. Bloqueo de carga: asegurar que todos los datos iniciales estén listos
  if (!isAppReady) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100vh", width: "100vw", alignItems: "center", justifyContent: "center", background: T.bg0, color: T.white }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
          <div style={{ marginBottom: 16 }}>
            <img src={logoUrl} alt="Logo" style={{ width: 220, height: "auto", objectFit: "contain", transform: "translateX(12px)" }} />
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", color: T.whiteDim, fontSize: 13, fontWeight: 500 }}>
            <div style={{ width: 14, height: 14, border: `2px solid ${T.tealSoft}`, borderTopColor: T.teal, borderRadius: "50%", animation: "spin 1s linear infinite" }} />
            Cargando CRM...
          </div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  const lng = db.usuario?.idioma || "es";
  // Self-contained translator: t("Spanish key") â translated string for current language
  const t = (es) => {
    if (lng === "es") return es;
    const entry = DICT[es];
    if (!entry) return es;
    return entry[lng] || entry.en || es;
  };

  const MODULOS = [
    { id: "dashboard", label: t("Control Center"), role: t("Ventas"), comp: Dashboard },
    { id: "mi_dia", label: t("Mi Día de Ventas"), role: t("Ventas"), comp: MiDia },
    { id: "asistente", label: t("Asistente Ensing"), role: t("Ventas"), comp: QualifiBot, reqQualifi: true },
    { id: "pipeline", label: t("Pipeline (Kanban)"), role: t("Ventas"), comp: Pipeline },
    { id: "deals", label: t("Deals / Oportunidades"), role: t("Ventas"), comp: Deals },
    { id: "proyectos", label: t("Proyectos & Entregas"), role: t("Ventas"), comp: ProyectosEntrega },
    { id: "ordenes_trabajo", label: t("Órdenes de Trabajo"), role: t("Ventas"), comp: OrdenesTrabajo },
    { id: "contactos", label: t("Directorio Contactos"), role: t("Agenda"), comp: Contactos },
    { id: "cliente_360", label: t("Expediente 360°"), role: t("Agenda"), comp: Cliente360 },
    { id: "empresas", label: t("Empresas"), role: t("Agenda"), comp: Empresas },
    { id: "actividades", label: t("Registro Actividades"), role: t("Agenda"), comp: Actividades },
    { id: "tareas", label: t("Gestión de Tareas"), role: t("Agenda"), comp: Tareas },
    { id: "agenda_citas", label: t("Agenda de Citas"), role: t("Agenda"), comp: AgendaCitas },
    { id: "catalogo", label: t("Catálogo & Precios"), role: t("Facturación"), comp: Productos },
    { id: "cotizaciones", label: t("Propuestas & Cotizaciones"), role: t("Facturación"), comp: Cotizaciones },
    { id: "contratos", label: t("Contratos & Firmas"), role: t("Facturación"), comp: ContratosLegales },
    { id: "portal_clientes", label: t("Portal & Cobros"), role: t("Facturación"), comp: PortalClientes },
    { id: "caja", label: t("Caja"), role: t("Facturación"), comp: Caja },
    { id: "tienda", label: t("Tienda"), role: t("Facturación"), comp: Tienda },
    { id: "facturacion", label: t("Facturación"), role: t("Facturación"), comp: Facturacion },
    { id: "finanzas", label: t("Finanzas & Comisiones"), role: t("Facturación"), comp: Finanzas, adminOnly: true },
    { id: "inbox_unico", label: t("Bandeja Omnicanal"), role: t("Comunicación"), comp: BandejaOmnicanal },
    { id: "chat_equipo", label: t("Chat de Equipo"), role: t("Comunicación"), comp: ChatEquipo },
    { id: "email", label: t("Bandeja de Correo"), role: t("Comunicación"), comp: ModuloEmail },
    { id: "whatsapp", label: t("WhatsApp"), role: t("Comunicación"), comp: ChatWhatsApp, reqWhatsApp: true },
    { id: "telegram", label: t("Telegram"), role: t("Comunicación"), comp: ChatTelegram },
    { id: "instagram", label: t("Instagram"), role: t("Comunicación"), comp: ChatInstagram },
    { id: "facebook", label: t("Facebook"), role: t("Comunicación"), comp: ChatFacebook },
    { id: "programados", label: t("Mensajes Programados"), role: t("Comunicación"), comp: MensajesProgramados },
    { id: "plantillas", label: t("Plantillas Email"), role: t("Comunicación"), comp: PlantillasEmail },
    { id: "calendario", label: t("Calendario Global"), role: t("Herramientas"), comp: Calendario },
    { id: "tickets", label: t("Tickets & Soporte"), role: t("Herramientas"), comp: TicketsSoporte },
    { id: "activos", label: t("Activos & Renovaciones"), role: t("Herramientas"), comp: ActivosClientes },
    { id: "documentos", label: t("Gestión Documental"), role: t("Sistema"), comp: Documentos },
    { id: "email_sequences", label: t("Secuencias Email"), role: t("Comunicación"), comp: EmailSequences },
    { id: "workflows", label: t("Automatizaciones"), role: t("Sistema"), comp: Automatizaciones, managerOrAdminOnly: true },
    { id: "notas", label: t("Notas Internas"), role: t("Herramientas"), comp: Notas },
    { id: "playbook", label: t("Sales Playbook"), role: t("Herramientas"), comp: Playbook },
    { id: "reportes", label: t("Reportes Analíticos"), role: t("Herramientas"), comp: Reportes },
    { id: "encuestas", label: t("Encuestas & Reseñas"), role: t("Herramientas"), comp: EncuestasNPS },
    { id: "hygiene", label: t("Limpieza de Datos"), role: t("Herramientas"), comp: DataHygiene },
    { id: "auditoria", label: t("Auditoría & Respaldos"), role: t("Sistema"), comp: AuditoriaRespaldos, adminOnly: true },
    { id: "config", label: t("Configuración"), role: t("Sistema"), comp: Configuracion },
    { id: "formularios", label: t("Form Builder"), role: t("Captación Leads"), comp: Formularios },
    { id: "tarjetas_digitales", label: t("Tarjetas Digitales QR"), role: t("Captación Leads"), comp: TarjetasDigitales },
    { id: "catalogo_publico", label: t("Catálogo Público"), role: t("Captación Leads"), comp: CatalogoPublicoAdmin },
    { id: "widget_web", label: t("Widget Web"), role: t("Captación Leads"), comp: WidgetWeb },
    { id: "websites", label: t("Landing Pages"), role: t("Captación Leads"), comp: Websites },
    { id: "soporte", label: t("Soporte ENSING"), role: t("Sistema"), comp: Soporte },
  ].filter(m => {
    // 1. Permisos Administrativos (adminOnly / managerOrAdminOnly)
    if (m.adminOnly && db.usuario?.role !== "admin") return false;
    if (m.managerOrAdminOnly && !canConfigureLeadSettings(db.usuario)) return false;

    // 1b. Permisos Asistente Ensing
    if (m.reqQualifi && !checkPlanLimit(db, "qualifi")) return false;

    // 2. Permisos WhatsApp (reqWhatsApp)
    if (!m.reqWhatsApp) return true;
    
    // Prioridad absoluta al interruptor (si es false, se oculta para todos)
    if (db.usuario?.whatsappAccess === false) return false;
    
    // Fallback para administradores
    if (db.usuario?.role === "admin") return true;
    
    // Acceso explícito por el interruptor para otros roles
    return db.usuario?.whatsappAccess === true;
  });



  const grp = MODULOS.reduce((acc, m) => { (acc[m.role] = acc[m.role] || []).push(m); return acc; }, {});
  const ModuloActivo = MODULOS.find(m => m.id === modulo)?.comp || Dashboard;

  const esAdminGlobal = db.usuario?.org_id === OWNER_ORG_ID;
  const isOwnerAuditing = !esAdminGlobal && Boolean(db.usuario?.id && localStorage.getItem("crm_owner_id") === db.usuario.id);
  const orgActiva = (db.organizacion || []).find(o => o.id === db.usuario?.org_id) || null;
  const orgAccess = orgActiva ? evaluateOrgAccess(orgActiva) : null;

  const handleReturnToOwnerOrg = async () => {
    try {
      const userUpdate = { ...db.usuario, org_id: OWNER_ORG_ID };
      const { error } = await guardarEnSupa("usuariosApp", userUpdate);
      if (!error) {
        sessionStorage.removeItem("crm_db_cache");
        localStorage.setItem("crm_usuario_activo", JSON.stringify(userUpdate));
        window.location.reload();
      }
    } catch (_) {}
  };

  const executeLogout = async (isGlobal = false) => {
    setLoggingOut(true);
    setShowLogoutConfirm(false);
    const currentEmail = db.usuario?.email || null;
    const currentUserId = db.usuario?.id || null;
    const currentOrgId = db.usuario?.org_id || null;

    try {
      if (isGlobal && (currentEmail || currentUserId)) {
        const logoutPayload = {
          email: currentEmail,
          user_id: currentUserId,
          org_id: currentOrgId,
          ts: Date.now()
        };
        // 1. Expulsar instantáneamente a cualquier otro PC/celular abierto (Socket.IO + Supabase Broadcast)
        try { window.emitCrmSync?.("crm_force_logout", logoutPayload); } catch (_) {}
        await Promise.race([
          sendBroadcast("force_logout", logoutPayload).catch(() => {}),
          new Promise(r => setTimeout(r, 900))
        ]);
      }

      // 2. Revocar sesión en Supabase Auth (scope 'global' invalida todos los tokens en servidor)
      await revokeSupabaseSession(isGlobal ? "global" : "local");
    } catch (err) {
      console.error("Error during logout:", err);
    } finally {
      clearLocalAuthStorage();
      const targetUrl = window.location.origin + window.location.pathname;
      window.location.replace(targetUrl);
      setTimeout(() => { try { window.location.reload(); } catch (_) {} }, 250);
    }
  };

  const handleDirectLogout = () => {
    executeLogout(false);
  };

  // Bloqueo automático en tiempo real para organizaciones vencidas o desactivadas (nunca bloquea al dueño)
  if (orgActiva && orgAccess?.bloqueada && !esAdminGlobal && !isOwnerAuditing) {
    return (
      <>
        <SubscriptionLockScreen
          org={orgActiva}
          access={orgAccess}
          usuario={db.usuario}
          logoUrl={logoUrl}
          onLogout={handleDirectLogout}
          guardarEnSupa={guardarEnSupa}
          setDb={setDb}
        />
        <Toaster position="top-center" theme="dark" />
      </>
    );
  }

  const propsModulo = { db, setDb, guardarEnSupa, eliminarDeSupa, sendBroadcast, t, setModulo, cargandoFondo, focusEmailId, setFocusEmailId, focusDealId, setFocusDealId, focusContactoId, setFocusContactoId, estadoSupa, isOnline, pendingSyncCount, sincronizarPendientes, esAdminGlobal: esAdminGlobal || isOwnerAuditing, recargar, applyTheme };
  const teamUnreadCount = countTotalUnreadTeamMessages(db.team_chat_rooms, db.team_chat_messages, db.usuario);
  const pendingSchedCount = (db.scheduled_messages || []).filter(m => m && m.estado === "pendiente").length;
  const urgentCobrosCount = (db.cobros_recurrentes || []).filter(c => {
    if (!c || c.estado !== "activo" || !c.proximo_cobro) return false;
    const target = new Date(String(c.proximo_cobro).slice(0, 10) + "T00:00:00");
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return !isNaN(target.getTime()) && Math.round((target.getTime() - today.getTime()) / 86400000) <= 7;
  }).length + (db.enlaces_cobro || []).filter(p => p && p.estado === "comprobante_subido").length + (db.planes_pago || []).reduce((acc, pl) => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const overdue = (pl?.cuotas || []).filter(c => {
      if (!c || c.estado === "pagada" || !c.fecha_vencimiento) return false;
      const d = new Date(String(c.fecha_vencimiento).slice(0, 10) + "T00:00:00");
      return !isNaN(d.getTime()) && d <= today;
    }).length;
    return acc + overdue;
  }, 0);
  const pendingWorkOrdersCount = (db.ordenes_trabajo || []).filter(o => o && (o.estado === "programada" || o.estado === "en_sitio" || o.estado === "pendiente_firma")).length;
  const openCajaCount = (db.caja_sesiones || []).filter(s => s && s.estado === "abierta").length;
  const openTicketsCount = (db.tickets_soporte || []).filter(tk => tk && (tk.estado === "abierto" || tk.estado === "en_progreso")).length;
  const expiringAssetsCount = (db.activos_clientes || []).filter(a => {
    if (!a || a.estado === "cancelado" || !a.fecha_vencimiento) return false;
    const target = new Date(String(a.fecha_vencimiento).slice(0, 10) + "T00:00:00");
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return !isNaN(target.getTime()) && Math.round((target.getTime() - today.getTime()) / 86400000) <= 30;
  }).length;
  void teamUnreadTick;

  return (
    <div style={{ display: "flex", height: "var(--app-height, 100dvh)", width: "100vw", maxWidth: "100%", overflow: "hidden", background: T.bg0, color: T.white, position: "relative" }}>
      {/* BACKDROP MÓVIL PARA EL MENÚ DRAWER */}
      {isMobile && mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(9, 9, 11, 0.55)", backdropFilter: "blur(3px)", zIndex: 1990, animation: "fadeIn .15s ease-out" }}
        />
      )}

      {/* SIDEBAR (Fijo en escritorio, Drawer deslizante en celular) */}
      {(!isMobile || mobileMenuOpen) && (
      <div style={{
        width: isMobile ? 264 : (menuAbierto ? 220 : 60),
        maxWidth: isMobile ? "82vw" : undefined,
        background: T.bg1,
        borderRight: `1px solid ${T.border}`,
        display: "flex",
        flexDirection: "column",
        transition: isMobile ? "none" : "width .2s ease",
        overflow: "hidden",
        flexShrink: 0,
        zIndex: isMobile ? 2000 : 50,
        position: isMobile ? "fixed" : "relative",
        top: isMobile ? 0 : undefined,
        left: isMobile ? 0 : undefined,
        bottom: isMobile ? 0 : undefined,
        paddingTop: isMobile ? "env(safe-area-inset-top, 0px)" : undefined,
        paddingBottom: isMobile ? "env(safe-area-inset-bottom, 0px)" : undefined,
        boxShadow: isMobile ? "0 16px 40px rgba(0,0,0,0.3)" : "none",
        animation: isMobile ? "slideInLeft .2s cubic-bezier(0.16, 1, 0.3, 1)" : undefined
      }}>

        {/* CABECERA SIDEBAR */}
        <div style={{ height: 52, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", padding: (isMobile || menuAbierto) ? "0 14px" : "0 8px", justifyContent: (isMobile || menuAbierto) ? "space-between" : "center", flexShrink: 0 }}>
          {(isMobile || menuAbierto) && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <img src={logoUrl} alt="Ensing CRM" style={{ maxHeight: 32, maxWidth: 136, width: "auto", objectFit: "contain", display: "block" }} />
            </div>
          )}
          <button
            type="button"
            onClick={() => isMobile ? setMobileMenuOpen(false) : setMenuAbierto(!menuAbierto)}
            aria-label={isMobile ? "Cerrar menú" : "Alternar menú"}
            style={{ padding: 6, color: T.whiteDim, background: "transparent", border: "none", borderRadius: 6, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
            onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }}
            onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteDim; }}
          >
            <Ico k={isMobile ? "x" : "menu"} size={17} />
          </button>
        </div>

        {/* NAVEGACIÃN */}
        <div style={{ flex: 1, overflowY: "auto", padding: "12px 8px", display: "flex", flexDirection: "column", gap: 14 }}>
          {Object.entries(grp).map(([r, mods]) => (
            <div key={r}>
              {(isMobile || menuAbierto) && <div style={{ fontSize: 10, fontWeight: 600, color: T.whiteFade, textTransform: "uppercase", letterSpacing: ".08em", padding: "0 10px", marginBottom: 4 }}>{r}</div>}
              <div style={{ display: "flex", flexDirection: "column", gap: isMobile ? 2 : 1 }}>
                {mods.map(m => {
                  const act = modulo === m.id;
                  const showLabel = isMobile || menuAbierto;
                  const icons = { 
                    dashboard: "board", mi_dia: "star", asistente: "zap", pipeline: "funnel", deals: "dollar", proyectos: "layers", ordenes_trabajo: "wrench", contactos: "users", cliente_360: "idcard", empresas: "building", 
                    actividades: "lightning", tareas: "check", agenda_citas: "calendar", catalogo: "grid", cotizaciones: "check-circle", contratos: "note", portal_clientes: "link", inbox_unico: "inbox", chat_equipo: "message", email: "mail", whatsapp: "phone", 
                    telegram: "paper-plane", instagram: "camera", facebook: "users", programados: "clock", plantillas: "template", 
                    calendario: "calendar", tickets: "inbox", activos: "lock", documentos: "note", workflows: "var", notas: "note", reportes: "chart", encuestas: "star", 
                    auditoria: "shield", config: "cog", formularios: "template", tarjetas_digitales: "qr", catalogo_publico: "store", widget_web: "chat", websites: "link", playbook: "book", email_sequences: "mail",
                    hygiene: "hygiene", finanzas: "credit-card", caja: "wallet",
                    tienda: "grid", facturacion: "note", soporte: "mail"
                  };
                  const showCajaOpenDot = m.id === "caja" && openCajaCount > 0;
                  const showTeamBadge = m.id === "chat_equipo" && teamUnreadCount > 0;
                  const showSchedBadge = m.id === "programados" && pendingSchedCount > 0;
                  const showCobrosBadge = m.id === "portal_clientes" && urgentCobrosCount > 0;
                  const showTicketsBadge = m.id === "tickets" && openTicketsCount > 0;
                  const showActivosBadge = m.id === "activos" && expiringAssetsCount > 0;
                  const showWorkOrdersBadge = m.id === "ordenes_trabajo" && pendingWorkOrdersCount > 0;
                  return (
                    <button key={m.id} onClick={() => { setModulo(m.id); if (isMobile) setMobileMenuOpen(false); }} title={!showLabel ? m.label : undefined}
                      style={{ 
                        display: "flex", 
                        alignItems: "center", 
                        gap: 10, 
                        padding: isMobile ? "9px 12px" : (showLabel ? "6px 10px" : "8px"), 
                        width: "100%", 
                        border: act ? `1px solid ${T.border}` : "1px solid transparent", 
                        background: act ? T.bg2 : "transparent", 
                        color: act ? T.white : T.whiteOff, 
                        borderRadius: 6, 
                        cursor: "pointer", 
                        transition: "background .15s ease, color .15s ease, border-color .15s ease", 
                        fontFamily: "inherit", 
                        fontSize: isMobile ? 13.5 : 12.5,
                        fontWeight: act ? 600 : 500, 
                        justifyContent: showLabel ? "flex-start" : "center",
                        position: "relative",
                        overflow: "hidden"
                      }}
                      onMouseEnter={e => { 
                        if (!act) e.currentTarget.style.background = T.bg2; 
                        e.currentTarget.style.color = T.white; 
                      }}
                      onMouseLeave={e => { 
                        if (!act) e.currentTarget.style.background = "transparent"; 
                        e.currentTarget.style.color = act ? T.white : T.whiteOff; 
                      }}>
                      <Ico k={icons[m.id] || "grid"} size={isMobile ? 16 : 14} style={{ color: act ? T.white : T.whiteDim, flexShrink: 0 }} />
                      {showLabel && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "left" }}>{m.label}</span>}
                      {showCajaOpenDot && (
                        <span title="Turno de caja abierto" style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: T.green,
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 6,
                          right: showLabel ? undefined : 6
                        }} />
                      )}
                      {showWorkOrdersBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.teal,
                          color: T.btnText,
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {pendingWorkOrdersCount > 99 ? "99+" : pendingWorkOrdersCount}
                        </span>
                      )}
                      {showTeamBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.red,
                          color: "#FFFFFF",
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {teamUnreadCount > 99 ? "99+" : teamUnreadCount}
                        </span>
                      )}
                      {showSchedBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.teal,
                          color: T.btnText,
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {pendingSchedCount > 99 ? "99+" : pendingSchedCount}
                        </span>
                      )}
                      {showCobrosBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.amber,
                          color: "#111111",
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {urgentCobrosCount > 99 ? "99+" : urgentCobrosCount}
                        </span>
                      )}
                      {showTicketsBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.red,
                          color: "#FFFFFF",
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {openTicketsCount > 99 ? "99+" : openTicketsCount}
                        </span>
                      )}
                      {showActivosBadge && (
                        <span style={{
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 99,
                          background: T.amber,
                          color: "#111111",
                          fontSize: 10,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          position: showLabel ? "static" : "absolute",
                          top: showLabel ? undefined : 3,
                          right: showLabel ? undefined : 4
                        }}>
                          {expiringAssetsCount > 99 ? "99+" : expiringAssetsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* BOTÓN INSTALAR APP (PWA: Android, iPhone y PC) */}
        {!pwa.installed && (
          <div style={{ padding: (isMobile || menuAbierto) ? "10px 10px 12px" : "8px", borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => { if (isMobile) setMobileMenuOpen(false); pwa.triggerInstall(); }}
              title="Instalar Ensing CRM en tu dispositivo"
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: (isMobile || menuAbierto) ? "center" : "center",
                gap: 8,
                padding: (isMobile || menuAbierto) ? "8px 10px" : "8px",
                borderRadius: 6,
                border: `1px solid ${T.borderHi}`,
                background: T.bg0,
                color: T.white,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                fontFamily: "inherit"
              }}
            >
              <Ico k="download" size={14} style={{ color: T.white, flexShrink: 0 }} />
              {(isMobile || menuAbierto) && <span>Instalar App</span>}
            </button>
          </div>
        )}

      </div>
      )}

      {/* CONTENIDO PRINCIPAL */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden", background: T.bg0 }}>

        {/* TOPBAR (respeta safe-area superior de iPhone / Dynamic Island) */}
        <div style={{
          paddingTop: isMobile ? "env(safe-area-inset-top, 0px)" : 0,
          background: T.bg1,
          borderBottom: `1px solid ${T.border}`,
          flexShrink: 0,
          position: "relative",
          zIndex: 40
        }}>
        <div style={{ height: 52, display: "flex", alignItems: "center", justifyContent: "space-between", padding: isMobile ? "0 10px" : "0 20px", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú"
                style={{ width: 34, height: 34, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.white, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
              >
                <Ico k="menu" size={17} />
              </button>
            )}
            {!isMobile && (
              <>
                <span style={{ fontSize: 12.5, fontWeight: 500, color: T.whiteDim, whiteSpace: "nowrap" }}>Ensing CRM</span>
                <span style={{ fontSize: 12.5, color: T.borderHi }}>/</span>
              </>
            )}
            <span style={{ fontWeight: 600, fontSize: isMobile ? 14 : 13.5, color: T.white, letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {MODULOS.find(m => m.id === modulo)?.label || t("Cargando...")}
            </span>
          </div>
          <div style={{ display: "flex", gap: isMobile ? 4 : 8, alignItems: "center", flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setModulo("chat_equipo")}
              title="Chat de Equipo (1 a 1 y Grupos)"
              aria-label="Abrir Chat de Equipo"
              style={{
                background: modulo === "chat_equipo" ? T.bg2 : "transparent",
                border: modulo === "chat_equipo" ? `1px solid ${T.border}` : "1px solid transparent",
                borderRadius: 7,
                cursor: "pointer",
                position: "relative",
                padding: 7,
                display: "flex",
                alignItems: "center",
                color: (modulo === "chat_equipo" || teamUnreadCount > 0) ? T.white : T.whiteDim,
                transition: "transform .15s, background .15s"
              }}
              onMouseEnter={e => e.currentTarget.style.background = T.bg2}
              onMouseLeave={e => { if (modulo !== "chat_equipo") e.currentTarget.style.background = "transparent"; }}
            >
              <Ico k="message" size={18} />
              {teamUnreadCount > 0 && (
                <span style={{ position: "absolute", top: 3, right: 3, background: T.red, color: "#fff", fontSize: 9, fontWeight: 900, minWidth: 15, height: 15, padding: "0 3px", borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${T.bg1}` }}>
                  {teamUnreadCount > 99 ? "99+" : teamUnreadCount}
                </span>
              )}
            </button>
            <NotificationCenter db={db} guardarEnSupa={guardarEnSupa} setModulo={setModulo} />
            {/* Buscador Global Rápido */}
            {isMobile ? (
              <button
                type="button"
                onClick={() => setSpotlightOpen(true)}
                aria-label="Buscar"
                style={{ width: 32, height: 32, borderRadius: 6, border: `1px solid ${T.border}`, background: T.bg0, color: T.whiteOff, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
              >
                <Ico k="search" size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSpotlightOpen(true)}
                style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16,
                  background: T.bg0, border: `1px solid ${T.border}`, borderRadius: 6,
                  padding: "5px 8px 5px 10px", fontSize: 12, color: T.whiteDim,
                  width: 210, cursor: "pointer", fontFamily: "inherit", transition: "border-color .15s ease"
                }}
                onMouseEnter={e => e.currentTarget.style.borderColor = T.borderHi}
                onMouseLeave={e => e.currentTarget.style.borderColor = T.border}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <Ico k="search" size={13} />
                  <span>Búsqueda rápida...</span>
                </span>
                <kbd style={{ fontSize: 10, fontFamily: "inherit", fontWeight: 600, color: T.whiteDim, background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 4, padding: "1px 5px" }}>Ctrl K</kbd>
              </button>
            )}
            {(!isOnline || estadoSupa === "offline" || estadoSupa === "sincronizando" || pendingSyncCount > 0) ? (
              <IndSupa
                estado={!isOnline ? "offline" : estadoSupa}
                pendingCount={pendingSyncCount}
                onSync={() => sincronizarPendientes && sincronizarPendientes({ silent: false })}
              />
            ) : (
              <Btn variant="secundario" onClick={() => recargar && recargar()} style={{ padding: 6, borderRadius: 6 }} title="Actualizar datos"><Ico k="refresh" size={14} /></Btn>
            )}
            {/* PERFIL DE USUARIO Y DROPDOWN */}
            <div ref={userMenuRef} style={{ position: "relative" }}>
              <div 
                onClick={() => setShowUserMenu(!showUserMenu)}
                style={{ display: "flex", alignItems: "center", gap: isMobile ? 4 : 10, cursor: "pointer", padding: isMobile ? "2px 4px" : "4px 8px", borderRadius: 6, transition: "background .15s ease", background: showUserMenu ? T.bg2 : "transparent" }}
                onMouseEnter={e => e.currentTarget.style.background = T.bg2}
                onMouseLeave={e => { if (!showUserMenu) e.currentTarget.style.background = "transparent"; }}
              >
                {!isMobile && (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.white, lineHeight: 1.2 }}>{db.usuario?.name?.split(" ")[0]}</div>
                    <div style={{ fontSize: 11, color: T.whiteDim, lineHeight: 1.2 }}>
                      {db.usuario?.role === 'admin' ? 'Administrador' : db.usuario?.role === 'manager' ? 'Manager' : 'Ventas'}
                    </div>
                  </div>
                )}
                {db.usuario?.profilePic ? (
                  <img src={db.usuario.profilePic} alt="avatar" style={{ width: 30, height: 30, borderRadius: "50%", objectFit: "cover", border: `1.5px solid ${T.borderHi}` }} />
                ) : (
                  <Av text={db.usuario?.avatar} color={T.teal} size={30} fs={11} />
                )}
                {!isMobile && <Ico k="chevron-down" size={12} style={{ color: T.whiteDim, transform: showUserMenu ? "rotate(180deg)" : "none", transition: "transform .2s" }} />}
              </div>

              {/* MENU DROPDOWN */}
              {showUserMenu && (
                <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, width: 224, background: T.bg1, border: `1px solid ${T.borderHi}`, borderRadius: 8, boxShadow: "var(--shadow-premium)", zIndex: 1000, padding: 6, animation: "slideIn .15s ease-out" }}>
                  <div style={{ padding: "10px 12px", borderBottom: `1px solid ${T.border}`, marginBottom: 4 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.white }}>{db.usuario?.name}</div>
                    <div style={{ fontSize: 11, color: T.whiteDim }}>{db.usuario?.email}</div>
                  </div>
                  
                  <button 
                    onClick={() => { setModulo('config'); setShowUserMenu(false); }}
                    style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "transparent", border: "none", color: T.whiteOff, fontSize: 13, fontWeight: 500, borderRadius: 6, cursor: "pointer", textAlign: "left", transition: "background .15s" }}
                    onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteOff; }}
                  >
                    <Ico k="cog" size={15} /> Configuración de perfil
                  </button>

                  {!pwa.installed && (
                    <button
                      onClick={() => { setShowUserMenu(false); pwa.triggerInstall(); }}
                      style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "transparent", border: "none", color: T.whiteOff, fontSize: 13, fontWeight: 500, borderRadius: 6, cursor: "pointer", textAlign: "left", transition: "background .15s", marginTop: 2 }}
                      onMouseEnter={e => { e.currentTarget.style.background = T.bg2; e.currentTarget.style.color = T.white; }}
                      onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = T.whiteOff; }}
                    >
                      <Ico k="download" size={15} /> Instalar App (PC / Celular)
                    </button>
                  )}

                  <button 
                    onClick={() => { setShowLogoutConfirm(true); setShowUserMenu(false); }}
                    style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "transparent", border: "none", color: T.red, fontSize: 13, fontWeight: 500, borderRadius: 6, cursor: "pointer", textAlign: "left", transition: "background .15s", marginTop: 2 }}
                    onMouseEnter={e => { e.currentTarget.style.background = T.redS; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}
                  >
                    <Ico k="lock" size={15} /> Cerrar sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        </div>

        {/* BANNER DE PRUEBA / SUSCRIPCIÓN / RENOVACIÓN */}
        {orgActiva && orgAccess && (
          <SubscriptionBanner
            org={orgActiva}
            access={orgAccess}
            isOwnerAuditing={isOwnerAuditing}
            onOpenRenewal={() => setShowRenewalModal(true)}
            onPreviewLock={() => setPreviewLockOwner(true)}
            onReturnOwner={handleReturnToOwnerOrg}
          />
        )}

        {/* AREA DE TRABAJO */}
        <div style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          overflowX: "hidden",
          padding: isMobile ? (["whatsapp", "telegram", "instagram", "facebook", "email", "asistente", "chat_equipo"].includes(modulo) ? "8px 8px calc(8px + env(safe-area-inset-bottom, 0px))" : "12px 12px calc(16px + env(safe-area-inset-bottom, 0px))") : "18px 22px",
          position: "relative",
          background: T.bg0
        }}>
          {/* Mantener WhatsApp montado en segundo plano para cambiar de pestaña al instante sin recargar chats ni perder audios/fotos */}
          {MODULOS.some(m => m.id === "whatsapp") && (
            <div style={{ display: modulo === "whatsapp" ? "block" : "none", width: "100%", maxWidth: 1320, margin: "0 auto" }}>
              <ChatWhatsApp {...propsModulo} />
            </div>
          )}
          {modulo !== "whatsapp" && (
            <div key={modulo} className="animate-fade-in" style={{ width: "100%", maxWidth: 1320, margin: "0 auto" }}>
              <ModuloActivo {...propsModulo} />
            </div>
          )}
        </div>
      </div>

      {/* MODAL GUÍA DE INSTALACIÓN PWA (Android / iPhone / PC) */}
      <PwaInstallModal
        open={pwa.showGuide}
        onClose={() => pwa.setShowGuide(false)}
        isIOS={pwa.isIOS}
        isAndroid={pwa.isAndroid}
      />

      {/* MODAL RENOVACIÓN DE SUSCRIPCIÓN */}
      <RenewalModal
        open={showRenewalModal}
        onClose={() => setShowRenewalModal(false)}
        org={orgActiva}
        usuario={db.usuario}
        guardarEnSupa={guardarEnSupa}
        setDb={setDb}
      />

      {/* PREVIEW DE BLOQUEO PARA EL DUEÑO EN MODO AUDITORÍA */}
      {previewLockOwner && orgActiva && orgAccess && (
        <SubscriptionLockScreen
          org={orgActiva}
          access={orgAccess}
          usuario={db.usuario}
          logoUrl={logoUrl}
          previewMode
          onClosePreview={() => setPreviewLockOwner(false)}
          guardarEnSupa={guardarEnSupa}
          setDb={setDb}
        />
      )}

      {/* GLOBAL OMNIBAR */}
      <SpotlightSearch
        db={db}
        open={spotlightOpen}
        onClose={() => setSpotlightOpen(false)}
        onNavigate={(m) => setModulo(m)}
        onLogout={() => setShowLogoutConfirm(true)}
        applyTheme={applyTheme}
      />

      {/* NOTIFICACIONES MODERNAS (SILEO) - PHYSICS BASED GOOEY TOASTS */}
      <Toaster position="top-center" theme="dark" />

      <ConfirmModal
        open={showLogoutConfirm}
        onClose={() => { setShowLogoutConfirm(false); setLogoutGlobal(false); }}
        onConfirm={() => {
          const globalFlag = Boolean(logoutGlobal);
          executeLogout(globalFlag);
        }}
        title="¿Cerrar sesión?"
        description={logoutGlobal
          ? "Se cerrará tu sesión aquí y en todos los demás navegadores y celulares donde esté abierta tu cuenta."
          : "Esta acción cerrará tu sesión actual de forma segura."}
        confirmText="Confirmar Cierre"
        variant="danger"
        extraContent={
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '10px 14px', background: 'rgba(255,255,255,0.03)', borderRadius: 12, border: `1px solid ${T.borderHi}` }}>
            <input
              type="checkbox"
              checked={logoutGlobal}
              onChange={e => setLogoutGlobal(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: T.teal }}
            />
            <span style={{ fontSize: 13, color: T.whiteDim, fontWeight: 500 }}>
              Cerrar sesión en todos los dispositivos
            </span>
          </label>
        }
      />
    </div>
  );
}