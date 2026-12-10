from django.urls import path

from . import views

urlpatterns = [
    # public
    path("emergencies/", views.EmergencyCreateView.as_view()),
    path("emergencies/<uuid:public_id>/", views.EmergencyStatusView.as_view()),
    path("emergencies/<uuid:public_id>/cancel/", views.EmergencyCancelView.as_view()),
    # hospital staff
    path("auth/login/", views.HospitalLoginView.as_view()),
    path("dispatch/overview/", views.HospitalOverviewView.as_view()),
    path("dispatch/requests/<int:pk>/assign/", views.HospitalAssignView.as_view()),
    path("dispatch/requests/<int:pk>/decline/", views.HospitalDeclineView.as_view()),
    path("dispatch/requests/<int:pk>/forward/", views.HospitalForwardView.as_view()),
    path("dispatch/ambulances/<int:pk>/reset-link/", views.AmbulanceResetLinkView.as_view()),
    # ambulance driver
    path("driver/me/", views.DriverMeView.as_view()),
    path("driver/location/", views.DriverLocationView.as_view()),
    path("driver/advance/", views.DriverAdvanceView.as_view()),
]
