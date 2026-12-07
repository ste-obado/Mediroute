from django.urls import path

from . import views

urlpatterns = [
    # public
    path("emergencies/", views.EmergencyCreateView.as_view()),
    path("emergencies/<uuid:public_id>/", views.EmergencyStatusView.as_view()),
    path("emergencies/<uuid:public_id>/cancel/", views.EmergencyCancelView.as_view()),
    # dispatcher
    path("auth/login/", views.DispatcherLoginView.as_view()),
    path("dispatch/overview/", views.DispatchOverviewView.as_view()),
    path("dispatch/requests/<int:pk>/assign/", views.DispatchAssignView.as_view()),
    path("dispatch/requests/<int:pk>/decline/", views.DispatchDeclineView.as_view()),
    # driver
    path("driver/me/", views.DriverMeView.as_view()),
    path("driver/location/", views.DriverLocationView.as_view()),
    path("driver/advance/", views.DriverAdvanceView.as_view()),
]
